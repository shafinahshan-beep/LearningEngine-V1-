import { Types } from "mongoose"
import { parseYouTubeUrl, playlistUrl, watchUrl } from "@learning-engine/course-generator"

import { QueueUnavailableError } from "../jobs/errors.js"
import { withQueue } from "../jobs/queue.js"
import { clearLog, setGeneration } from "../jobs/track.js"
import { Course, CourseModule, GenerationLog, Lesson, COURSE_LEVELS } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"
import { clearCourseProgress } from "./progress.service.js"

export type GenerateInput = {
  url: string
  title?: string
  category?: string
  level?: (typeof COURSE_LEVELS)[number]
  language?: string
  /** Build again from scratch even if a course for this source exists. */
  regenerate?: boolean
}

const RUNNING_STATES = new Set(["waiting", "active", "delayed", "prioritized", "waiting-children"])
const QUEUE_DOWN = "The job queue (Redis) is unavailable, so the build couldn't be started. Rebuild once Redis is back."

/** The current build job's state, or null if there is none. */
async function jobState(courseId: string): Promise<string | null> {
  const course = await Course.findById(courseId).select("generation.jobId").lean()
  const jobId = course?.generation?.jobId
  if (!jobId) return null
  return withQueue(async (q) => {
    const job = await q.getJob(jobId)
    return job ? job.getState() : null
  })
}

/** True if this course's current build job is queued or running. */
export async function isBuildRunning(courseId: string): Promise<boolean> {
  const state = await jobState(courseId)
  return state !== null && RUNNING_STATES.has(state)
}

/** Queues a build. Steps already finished are kept, so this also resumes a failed or stalled build. */
async function enqueue(courseId: string) {
  const course = await Course.findByIdAndUpdate(
    courseId,
    {
      $inc: { "generation.attempts": 1 },
      $set: { "generation.state": "queued", "generation.stage": "Waiting to start", "generation.error": null, "generation.finishedAt": null },
    },
    { returnDocument: "after" }
  )
  if (!course) throw HttpError.notFound("Course not found")
  // A fresh job id per build: BullMQ ignores a job whose id it has already seen.
  const jobId = `course-${courseId}-${course.generation!.attempts}`
  try {
    await withQueue((q) => q.add("build", { courseId }, { jobId }))
  } catch (err) {
    if (err instanceof QueueUnavailableError) {
      // Leave the course in a state the admin can act on, not "queued" forever.
      await setGeneration(courseId, { state: "failed", stage: "Build failed", error: QUEUE_DOWN, finishedAt: new Date() })
    }
    throw err
  }
  await Course.updateOne({ _id: courseId }, { $set: { "generation.jobId": jobId } })
  return jobId
}

async function existingResult(course: { id: string; generation?: { jobId?: string | null } | null }) {
  const running = await isBuildRunning(course.id)
  return { courseId: course.id, jobId: course.generation?.jobId ?? null, status: running ? ("already-building" as const) : ("exists" as const) }
}

/**
 * Starts generating a course from a YouTube link. The same link returns the existing course
 * (unless `regenerate`), so a source is never built twice.
 */
export async function startGeneration(input: GenerateInput) {
  const source = parseYouTubeUrl(input.url)
  if (!source) throw HttpError.badRequest("Only YouTube video and playlist links are supported")

  const existing = await Course.findOne({ "source.type": source.type, "source.youtubeId": source.id })
  if (existing) {
    const id = existing.id as string
    if (!input.regenerate || (await isBuildRunning(id))) return existingResult(existing)
    if (existing.status === "published") throw HttpError.conflict("Unpublish this course before regenerating it")
    await Promise.all([clearLog(id), Lesson.deleteMany({ courseId: id }), CourseModule.deleteMany({ courseId: id }), clearCourseProgress(id)])
    await Course.updateOne(
      { _id: id },
      {
        $set: {
          ...(input.title ? { title: input.title } : {}),
          ...(input.category ? { category: input.category } : {}),
          ...(input.level ? { level: input.level } : {}),
          ...(input.language ? { language: input.language } : {}),
          lessonCount: 0,
          "generation.titleProvided": Boolean(input.title),
          "generation.levelProvided": Boolean(input.level),
          "generation.progress": 0,
          "generation.startedAt": null,
          "generation.warnings": [],
        },
      }
    )
    return { courseId: id, jobId: await enqueue(id), status: "queued" as const }
  }

  const _id = new Types.ObjectId()
  try {
    await Course.create({
      _id,
      title: input.title ?? "Untitled course",
      slug: `draft-${_id.toHexString()}`,
      category: input.category ?? "General",
      level: input.level ?? "all-levels",
      language: input.language ?? "English",
      source: { type: source.type, youtubeId: source.id, url: source.type === "playlist" ? playlistUrl(source.id) : watchUrl(source.id) },
      generation: { titleProvided: Boolean(input.title), levelProvided: Boolean(input.level) },
    })
  } catch (err) {
    // Two requests for the same link at once (a double click): the second one gets the first one's course.
    if (typeof err === "object" && err && "code" in err && err.code === 11000) {
      const winner = await Course.findOne({ "source.type": source.type, "source.youtubeId": source.id })
      if (winner) return existingResult(winner)
    }
    throw err
  }
  return { courseId: _id.toHexString(), jobId: await enqueue(_id.toHexString()), status: "queued" as const }
}

/** Resumes a failed or stalled build (finished steps are kept; lessons whose notes failed are retried). */
export async function rebuild(courseId: string) {
  if (!Types.ObjectId.isValid(courseId) || !(await Course.exists({ _id: courseId }))) throw HttpError.notFound("Course not found")
  if (await isBuildRunning(courseId)) throw HttpError.conflict("This course is already being built")
  // Failed lesson-note steps must run again.
  await GenerationLog.deleteMany({ courseId, step: /^lesson:/, state: "failed" })
  await setGeneration(courseId, { progress: 0 })
  return { courseId, jobId: await enqueue(courseId), status: "queued" as const }
}

/** Retries the notes of one lesson by resuming the build for just that step. */
export async function rewriteLesson(courseId: string, lessonId: string) {
  const lesson = await Lesson.findOne({ _id: lessonId, courseId })
  if (!lesson) throw HttpError.notFound("Lesson not found")
  if (lesson.sourceQuality === "metadata-only") throw HttpError.badRequest("This lesson has no transcript to write notes from")
  if (await isBuildRunning(courseId)) throw HttpError.conflict("This course is being built right now; try again when the build finishes")
  await Lesson.updateOne({ _id: lessonId }, { $set: { notesStatus: "pending" } })
  await GenerationLog.deleteMany({ courseId, step: `lesson:${lesson.position}` })
  return rebuild(courseId)
}

/**
 * Progress and log for the dashboard.
 * - `stalled`: the course says it is building but no job is queued or running (the worker died, or
 *   Redis lost the job). The admin can rebuild.
 * - `noWorker`: a job is waiting but no worker is connected to pick it up.
 * - Log rows left "running" by a build that is no longer running are reported as "interrupted".
 */
export async function buildStatus(courseId: string) {
  if (!Types.ObjectId.isValid(courseId)) throw HttpError.notFound("Course not found")
  const course = await Course.findById(courseId).select("title generation status").lean()
  if (!course) throw HttpError.notFound("Course not found")
  const [log, state, workers] = await Promise.all([
    GenerationLog.find({ courseId }).sort({ startedAt: 1 }).select("-result -__v -courseId").lean(),
    jobState(courseId),
    withQueue((q) => q.getWorkersCount()),
  ])
  const running = state !== null && RUNNING_STATES.has(state)
  const genState = course.generation?.state ?? "queued"
  return {
    courseId,
    title: course.title,
    status: course.status,
    generation: course.generation,
    running,
    stalled: !running && genState !== "completed" && genState !== "failed",
    noWorker: running && state !== "active" && workers === 0,
    workers,
    log: log.map((row) => (row.state === "running" && !running ? { ...row, state: "interrupted" as const } : row)),
  }
}
