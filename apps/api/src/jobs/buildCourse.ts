/**
 * The course build: YouTube link → videos → transcripts → lesson plan → modules → notes → details.
 *
 * Each step saves its result before the next one starts (see track.ts). If the worker crashes or a
 * step throws, BullMQ retries the job and it resumes from the first unfinished step. Errors that
 * retrying can't fix (bad link, no captions anywhere) throw UnrecoverableError and fail at once.
 */
import { UnrecoverableError } from "bullmq"
import { Types } from "mongoose"

import { env } from "../config/env.js"
import { Course, CourseModule, Lesson } from "../models/index.js"
import { LlmError, mapLimit, type LlmModel } from "../providers/llm/index.js"
import type { TranscriptProvider } from "../providers/transcript/index.js"
import { fetchSource as fetchYouTubeSource, SourceError, type SourceMeta } from "../providers/youtube/youtubeApi.js"
import { planModules } from "../services/planning/modules.js"
import { planVideo } from "../services/planning/planVideo.js"
import type { PlannedLesson, PlanVideo } from "../services/planning/types.js"
import { ensureTranscript, getTranscriptLines, upsertVideos } from "../services/video.service.js"
import { writeCourseDetails } from "../services/writing/courseDetails.js"
import { writeLesson } from "../services/writing/writeLesson.js"
import { logger } from "../utils/logger.js"
import { slugify } from "../utils/slug.js"
import { clock } from "../utils/time.js"
import { sliceLines } from "../utils/transcriptLines.js"
import { BuildError } from "./errors.js"
import { logStep, setGeneration, step } from "./track.js"

export type BuildDeps = {
  fetchSource: (source: { type: "video" | "playlist"; id: string }) => Promise<SourceMeta>
  models?: LlmModel[]
  transcriptProviders?: TranscriptProvider[]
}

const defaultDeps: BuildDeps = { fetchSource: fetchYouTubeSource }

/** Below this much spoken text a lesson gets no notes. */
const MIN_SPOKEN_CHARS = 300
const spokenChars = (lines: string) => lines.replace(/^\[\d{2}:\d{2}:\d{2}\]\s*/gm, "").replace(/\s+/g, " ").trim().length

const NO_CAPTIONS = "None of these videos have captions, so there is nothing to build lessons from. Upload a transcript for at least one video, then rebuild."

type MetaResult = {
  title: string
  description: string
  videos: PlanVideo[]
  totalSeconds: number
  skipped: number
}

/** Progress bands: metadata 0–5, transcripts 5–15, planning 15–30, modules 30–35, notes 35–95, finish 95–100. */
export async function buildCourse(courseId: string, deps: BuildDeps = defaultDeps): Promise<{ lessons: number; modules: number }> {
  const course = await Course.findById(courseId)
  if (!course) throw new UnrecoverableError(`Course ${courseId} no longer exists`)
  const titleProvided = Boolean(course.generation?.titleProvided)
  await setGeneration(courseId, {
    state: "extracting",
    progress: 1,
    stage: "Reading the YouTube source",
    error: null,
    startedAt: course.generation?.startedAt ?? new Date(),
  })

  // 1. Metadata
  const meta = await step<MetaResult>(
    courseId,
    "metadata",
    "Reading YouTube metadata",
    async () => {
      let source: SourceMeta
      try {
        source = await deps.fetchSource({ type: course.source!.type, id: course.source!.youtubeId })
      } catch (err) {
        // Quota and API hiccups can pass; a missing, empty or oversized source will not.
        if (err instanceof SourceError && err.code !== "QUOTA_EXCEEDED" && err.code !== "API_ERROR") {
          throw new UnrecoverableError(err.message)
        }
        throw err
      }
      await upsertVideos(source.videos)
      await Course.updateOne(
        { _id: courseId },
        {
          $set: {
            videoIds: source.videos.map((v) => v.youtubeId),
            totalSeconds: source.totalSeconds,
            thumbnailUrl: source.thumbnailUrl,
            ...(titleProvided ? {} : { title: source.title }),
          },
        }
      )
      return {
        title: titleProvided ? course.title : source.title,
        description: source.description.slice(0, 3000),
        videos: source.videos.map((v) => ({ youtubeId: v.youtubeId, title: v.title, durationSeconds: v.durationSeconds, chapters: v.chapters })),
        totalSeconds: source.totalSeconds,
        skipped: source.skipped,
      }
    },
    (r) => `${r.videos.length} video${r.videos.length === 1 ? "" : "s"}, ${clock(r.totalSeconds)}${r.skipped ? `, ${r.skipped} unavailable skipped` : ""}`
  )
  await setGeneration(courseId, { progress: 5 })

  // 2. Transcripts, one video at a time (keeps transcript providers' rate limits happy).
  await setGeneration(courseId, { state: "transcribing", stage: "Reading captions" })
  const hasTranscript = new Map<string, boolean>()
  for (const [i, v] of meta.videos.entries()) {
    const status = await step(
      courseId,
      `captions:${v.youtubeId}`,
      meta.videos.length > 1 ? `Reading captions: ${v.title}` : "Reading captions",
      async () => {
        try {
          return (await ensureTranscript(v.youtubeId, { providers: deps.transcriptProviders })).status
        } catch (err) {
          // Every caption source failed (not "no captions"): the job retries; this is what the admin sees if it gives up.
          throw new BuildError(`Couldn't read the captions of "${v.title}": ${err instanceof Error ? err.message : String(err)}`)
        }
      },
      (s) => (s === "unavailable" ? "No captions: lessons will be built from chapters only" : `${clock(v.durationSeconds)} of captions`)
    )
    hasTranscript.set(v.youtubeId, status !== "unavailable")
    await setGeneration(courseId, { progress: 5 + (10 * (i + 1)) / meta.videos.length })
  }
  if (![...hasTranscript.values()].some(Boolean)) throw new UnrecoverableError(NO_CAPTIONS)

  // 3. Plan each video's lessons.
  await setGeneration(courseId, { state: "planning", stage: "Planning lessons" })
  let planned = 0
  const plans = await mapLimit(meta.videos, env.LLM_CONCURRENCY, async (v) => {
    const lessons = await step(
      courseId,
      `plan:${v.youtubeId}`,
      meta.videos.length > 1 ? `Planning lessons: ${v.title}` : "Planning lessons",
      async () => {
        const lines = hasTranscript.get(v.youtubeId) ? await getTranscriptLines(v.youtubeId) : ""
        return planVideo(v, lines, { courseTitle: meta.title, models: deps.models })
      },
      (r) =>
        `${r.lessons.length} lesson${r.lessons.length === 1 ? "" : "s"}` +
        (r.stats.models.length ? ` by ${r.stats.models.join(", ")}` : " from chapters/length") +
        (r.stats.fallbackWindows ? `, ${r.stats.fallbackWindows} part(s) without the AI` : "")
    )
    await setGeneration(courseId, { progress: 15 + (15 * ++planned) / meta.videos.length })
    return lessons.lessons
  })

  // 4. Save lessons in course order (playlist order, then time). Idempotent: replaces this course's lessons.
  const lessonCount = await step(
    courseId,
    "lessons",
    "Saving the lesson plan",
    async () => {
      const all: PlannedLesson[] = plans.flat()
      await CourseModule.deleteMany({ courseId })
      await Lesson.deleteMany({ courseId })
      await Lesson.insertMany(
        all.map((l, i) => ({
          ...l,
          courseId,
          position: i + 1,
          notesStatus: l.sourceQuality === "metadata-only" ? "skipped" : "pending",
        }))
      )
      return all.length
    },
    (n) => `${n} lessons`
  )

  // 5. Modules.
  await setGeneration(courseId, { state: "grouping", stage: "Grouping lessons into modules", progress: 30 })
  const moduleCount = await step(
    courseId,
    "modules",
    "Grouping lessons into modules",
    async () => {
      const lessons = await Lesson.find({ courseId }).sort({ position: 1 }).lean()
      const { modules } = await planModules(
        lessons.map((l) => ({ ...l, notes: undefined })) as unknown as PlannedLesson[],
        { courseTitle: meta.title, videoTitles: new Map(meta.videos.map((v) => [v.youtubeId, v.title])), models: deps.models }
      )
      await CourseModule.deleteMany({ courseId })
      const created = await CourseModule.insertMany(
        modules.map((m, i) => ({ courseId, position: i + 1, title: m.title, description: m.description, learningObjectives: m.learningObjectives }))
      )
      await Lesson.bulkWrite(
        modules.map((m, i) => ({
          updateMany: {
            filter: { courseId: new Types.ObjectId(courseId), position: { $gte: m.fromPosition, $lte: m.toPosition } },
            update: { $set: { moduleId: created[i]!._id } },
          },
        }))
      )
      return modules.length
    },
    (n) => `${n} module${n === 1 ? "" : "s"}`
  )
  await setGeneration(courseId, { progress: 35 })

  // 6. Notes, one lesson per step. A lesson whose notes fail is marked and the build goes on.
  await setGeneration(courseId, { state: "writing", stage: "Writing lesson notes" })
  const toWrite = await Lesson.find({ courseId, notesStatus: { $in: ["pending", "failed"] } }).sort({ position: 1 }).lean()
  const total = await Lesson.countDocuments({ courseId, notesStatus: { $ne: "skipped" } })
  let finished = total - toWrite.length
  const transcripts = new Map<string, string>()
  const linesFor = async (videoId: string) => {
    if (!transcripts.has(videoId)) transcripts.set(videoId, await getTranscriptLines(videoId))
    return transcripts.get(videoId)!
  }
  await mapLimit(toWrite, env.LLM_CONCURRENCY, async (lesson) => {
    const key = `lesson:${lesson.position}`
    const label = `Writing lesson ${lesson.position}: ${lesson.title}`
    try {
      await step(courseId, key, label, async () => {
        const lines = sliceLines(await linesFor(lesson.videoId), lesson.startSeconds, lesson.endSeconds)
        // Almost no speech in this stretch (music, silence, missing captions): notes would be made up.
        if (spokenChars(lines) < MIN_SPOKEN_CHARS) {
          await Lesson.updateOne({ _id: lesson._id }, { $set: { notesStatus: "skipped" } })
          return { title: lesson.title, sections: 0, model: "none (too little speech)" }
        }
        const w = await writeLesson({
          courseTitle: meta.title,
          plannedTitle: lesson.title,
          startSeconds: lesson.startSeconds,
          endSeconds: lesson.endSeconds,
          lines,
          models: deps.models,
        })
        await Lesson.updateOne({ _id: lesson._id }, { $set: { title: w.title, notes: w.notes, notesStatus: "written" } })
        return { title: w.title, sections: w.notes.sections.length, model: w.model }
      }, (r) => (r.sections ? `"${r.title}": ${r.sections} sections, by ${r.model}` : "Skipped: too little speech in this part for notes"))
    } catch (err) {
      if (!(err instanceof LlmError)) throw err
      await Lesson.updateOne({ _id: lesson._id }, { $set: { notesStatus: "failed" } })
      await logStep(courseId, key, label, "failed", `Notes could not be written: ${err.message}`)
      logger.warn({ courseId, position: lesson.position, err: err.message }, "Lesson notes failed")
    } finally {
      await setGeneration(courseId, { progress: 35 + (60 * ++finished) / Math.max(1, total) })
    }
  })

  // 7. Course details (title, description, objectives...). Optional: the course works without them.
  await setGeneration(courseId, { state: "finalizing", stage: "Writing the course description", progress: 95 })
  await step(
    courseId,
    "details",
    "Writing the course description",
    async () => {
      const [modules, lessons] = await Promise.all([
        CourseModule.find({ courseId }).sort({ position: 1 }).lean(),
        Lesson.find({ courseId }).sort({ position: 1 }).select("title summary moduleId").lean(),
      ])
      const result = await writeCourseDetails({
        sourceTitle: meta.title,
        sourceDescription: meta.description,
        modules: modules.map((m) => ({
          title: m.title,
          lessons: lessons.filter((l) => String(l.moduleId) === String(m._id)).map((l) => ({ title: l.title, summary: l.summary ?? "" })),
        })),
        models: deps.models,
      })
      if (!result) return { model: null }
      const d = result.details
      await Course.updateOne(
        { _id: courseId },
        {
          $set: {
            ...(titleProvided ? {} : { title: d.title }),
            description: d.description,
            overview: d.overview,
            targetAudience: d.targetAudience,
            prerequisites: d.prerequisites,
            learningObjectives: d.learningObjectives,
            ...(course.generation?.levelProvided ? {} : { level: d.level }),
          },
        }
      )
      // A one-module course names its module after the course; keep it in step with the new title.
      if (!titleProvided && modules.length === 1 && modules[0]!.title === meta.title) {
        await CourseModule.updateOne({ _id: modules[0]!._id }, { $set: { title: d.title } })
      }
      return { model: result.model }
    },
    (r) => (r.model ? `by ${r.model}` : "skipped: the AI was unavailable")
  )

  // 8. Finish: slug, totals, warnings.
  const fresh = (await Course.findById(courseId))!
  const [failedNotes, quietLessons] = await Promise.all([
    Lesson.countDocuments({ courseId, notesStatus: "failed" }),
    Lesson.countDocuments({ courseId, notesStatus: "skipped", sourceQuality: "transcript" }),
  ])
  const noCaptions = meta.videos.filter((v) => !hasTranscript.get(v.youtubeId)).length
  const warnings = [
    noCaptions ? `${noCaptions} video${noCaptions === 1 ? " has" : "s have"} no captions; their lessons follow chapters only and have no notes.` : "",
    failedNotes ? `${failedNotes} lesson${failedNotes === 1 ? " has" : "s have"} no notes because the AI failed. Rebuild to retry them.` : "",
    quietLessons ? `${quietLessons} lesson${quietLessons === 1 ? " has" : "s have"} too little speech for notes (music or silence?). Check ${quietLessons === 1 ? "it" : "them"}, or write notes by hand.` : "",
    meta.skipped ? `${meta.skipped} private, deleted or live video${meta.skipped === 1 ? " was" : "s were"} left out.` : "",
  ].filter(Boolean)
  await Course.updateOne(
    { _id: courseId },
    {
      $set: {
        slug: fresh.status === "published" ? fresh.slug : await uniqueSlug(fresh.title, courseId),
        lessonCount,
        totalSeconds: meta.totalSeconds,
        "generation.state": "completed",
        "generation.progress": 100,
        "generation.stage": "Ready for review",
        "generation.error": null,
        "generation.finishedAt": new Date(),
        "generation.warnings": warnings,
      },
    }
  )
  return { lessons: lessonCount, modules: moduleCount }
}

async function uniqueSlug(title: string, courseId: string): Promise<string> {
  const base = slugify(title)
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`
    const taken = await Course.exists({ slug: candidate, _id: { $ne: courseId } })
    if (!taken) return candidate
  }
}
