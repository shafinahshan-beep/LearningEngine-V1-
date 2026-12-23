import type { CourseLevel } from "./levels.js"
import { limitRequests, LlmError, mapLimit, type LlmModel } from "./llm/index.js"
import type { GeneratorLogger } from "./logger.js"
import { planModules } from "./planning/modules.js"
import { planVideo } from "./planning/planVideo.js"
import type { PlannedLesson } from "./planning/types.js"
import { canHaveNotes, courseWarnings, hasEnoughSpeech, moduleSharesCourseTitle } from "./rules.js"
import { fetchTranscript, type TranscriptProvider } from "./transcript/index.js"
import { youtubeCaptions } from "./transcript/youtubeCaptions.js"
import { sliceLines } from "./utils/transcriptLines.js"
import { parseYouTubeUrl, playlistUrl, watchUrl } from "./utils/youtubeUrl.js"
import { writeCourseDetails } from "./writing/courseDetails.js"
import { writeLesson, type LessonNotes } from "./writing/writeLesson.js"
import { fetchSource, type SourceMeta } from "./youtube/youtubeApi.js"

export type GeneratorConfig = {
  /** A YouTube Data API v3 key. */
  youtubeApiKey: string
  /** Tried in this order. */
  models: LlmModel[]
  /** Tried in this order. Default: the captions YouTube itself shows. */
  transcriptProviders?: TranscriptProvider[]
  /** Preferred caption language, e.g. "en". Default: the language spoken in the video. */
  transcriptLanguage?: string
  /** Longest wait for one caption provider. Default: 60 000. */
  transcriptTimeoutMs?: number
  /** AI requests at once. Keep low for a local model. Default: 2. */
  concurrency?: number
  /** Default: silent. */
  logger?: GeneratorLogger
}

export type GenerateInput = {
  /** A YouTube video or playlist link. */
  url: string
  /** Kept as it is, instead of a title from the AI. */
  title?: string
  /** Kept as it is, instead of a level from the AI. */
  level?: CourseLevel
}

export type GenerateProgress = { stage: string; percent: number }
export type GenerateOptions = { onProgress?: (progress: GenerateProgress) => void }

export type GeneratedLesson = {
  /** Order across the whole course, 1..N. */
  position: number
  videoId: string
  startSeconds: number
  endSeconds: number
  title: string
  summary: string
  /** "metadata-only": the video has no captions, so the lesson only follows its chapters. */
  sourceQuality: PlannedLesson["sourceQuality"]
  /** "skipped": there was nothing true to write notes from. */
  notesStatus: "written" | "failed" | "skipped"
  notes: LessonNotes | null
}

export type GeneratedModule = {
  position: number
  title: string
  description: string
  learningObjectives: string[]
  lessons: GeneratedLesson[]
}

/** A complete course as plain JSON. */
export type GeneratedCourse = {
  title: string
  description: string
  overview: string
  targetAudience: string
  level: CourseLevel
  prerequisites: string[]
  learningObjectives: string[]
  thumbnailUrl: string
  totalSeconds: number
  source: { type: "video" | "playlist"; youtubeId: string; url: string; channelTitle: string }
  modules: GeneratedModule[]
  /** What whoever reviews the course should know about it. */
  warnings: string[]
}

export type GenerateErrorCode = "BAD_URL" | "CAPTIONS_FAILED" | "NO_CAPTIONS"

/** No course can be made. Problems with the link's video or playlist are a SourceError instead. */
export class GenerateError extends Error {
  constructor(
    public readonly code: GenerateErrorCode,
    message: string,
    options?: ErrorOptions
  ) {
    super(message, options)
    this.name = "GenerateError"
  }
}

/**
 * Makes a course from a YouTube link, in memory: no database, queue or server. Nothing is saved on
 * the way, so a run that fails starts over.
 *
 * The API's build job (apps/api/src/jobs/buildCourse.ts) runs the same steps with every step saved.
 * Change the order or the rules in both; apps/api/tests/parity.test.ts compares their results.
 */
export class CourseGenerator {
  constructor(private readonly config: GeneratorConfig) {
    if (!config.models.length) throw new Error("CourseGenerator needs at least one AI model")
  }

  async generate(input: GenerateInput, options: GenerateOptions = {}): Promise<GeneratedCourse> {
    const { logger, concurrency = 2 } = this.config
    // Videos are planned side by side, and so are the parts of a long one: together they must stay within the limit.
    const models = limitRequests(this.config.models, concurrency)
    const report = (stage: string, percent: number) => options.onProgress?.({ stage, percent: Math.round(percent) })

    const link = parseYouTubeUrl(input.url)
    if (!link) throw new GenerateError("BAD_URL", "Only YouTube video and playlist links are supported")

    report("Reading the YouTube source", 0)
    const source = await fetchSource(link, this.config.youtubeApiKey)
    const givenTitle = input.title?.trim()
    const workingTitle = givenTitle || source.title

    const transcripts = await this.readCaptions(source, (done) => report("Reading captions", 5 + 10 * done))

    report("Planning lessons", 15)
    let planned = 0
    const plans = await mapLimit(source.videos, concurrency, async (video) => {
      const plan = await planVideo(video, transcripts.get(video.youtubeId)!, { courseTitle: workingTitle, models, concurrency, logger })
      report("Planning lessons", 15 + (15 * ++planned) / source.videos.length)
      return plan.lessons
    })
    const plannedLessons = plans.flat()

    report("Grouping lessons into modules", 30)
    const videoTitles = new Map(source.videos.map((v) => [v.youtubeId, v.title]))
    const { modules } = await planModules(plannedLessons, { courseTitle: workingTitle, videoTitles, models, logger })

    report("Writing lesson notes", 35)
    let written = 0
    const lessons = await mapLimit(plannedLessons, concurrency, async (lesson, i) => {
      const result = await this.finishLesson(lesson, i + 1, workingTitle, transcripts.get(lesson.videoId)!, models)
      report("Writing lesson notes", 35 + (60 * ++written) / plannedLessons.length)
      return result
    })

    report("Writing the course description", 95)
    const outline = modules.map((m) => ({ title: m.title, lessons: lessons.slice(m.fromPosition - 1, m.toPosition) }))
    const result = await writeCourseDetails({ sourceTitle: workingTitle, sourceDescription: source.description, modules: outline, models, logger })
    // Optional: without an answer from the AI the course keeps the source's title and has no description.
    const details = result?.details
    const title = givenTitle || details?.title.trim() || source.title
    const renameModule = moduleSharesCourseTitle(modules, workingTitle)

    const count = (test: (l: GeneratedLesson) => boolean) => lessons.filter(test).length
    const course: GeneratedCourse = {
      title,
      description: details?.description ?? "",
      overview: details?.overview ?? "",
      targetAudience: details?.targetAudience ?? "",
      level: input.level ?? details?.level ?? "all-levels",
      prerequisites: details?.prerequisites ?? [],
      learningObjectives: details?.learningObjectives ?? [],
      thumbnailUrl: source.thumbnailUrl,
      totalSeconds: source.totalSeconds,
      source: {
        type: link.type,
        youtubeId: link.id,
        url: link.type === "playlist" ? playlistUrl(link.id) : watchUrl(link.id),
        channelTitle: source.channelTitle,
      },
      modules: modules.map((m, i) => ({
        position: i + 1,
        title: renameModule ? title : m.title,
        description: m.description,
        learningObjectives: m.learningObjectives,
        lessons: outline[i]!.lessons,
      })),
      warnings: courseWarnings({
        videosWithoutCaptions: [...transcripts.values()].filter((lines) => !lines).length,
        lessonsFailed: count((l) => l.notesStatus === "failed"),
        lessonsTooQuiet: count((l) => l.notesStatus === "skipped" && canHaveNotes(l)),
        videosLeftOut: source.skipped,
      }),
    }
    report("Done", 100)
    return course
  }

  /** Each video's transcript, "" where it has no captions. One video at a time, to stay inside the providers' rate limits. */
  private async readCaptions(source: SourceMeta, report: (done: number) => void): Promise<Map<string, string>> {
    const { transcriptProviders = [youtubeCaptions], transcriptLanguage, transcriptTimeoutMs, logger } = this.config
    const transcripts = new Map<string, string>()
    report(0)
    for (const video of source.videos) {
      try {
        const transcript = await fetchTranscript(video.youtubeId, {
          providers: transcriptProviders,
          language: transcriptLanguage ?? video.audioLanguage ?? undefined,
          timeoutMs: transcriptTimeoutMs,
          logger,
        })
        transcripts.set(video.youtubeId, transcript?.lines ?? "")
      } catch (err) {
        const reason = err instanceof Error ? err.message : String(err)
        throw new GenerateError("CAPTIONS_FAILED", `Couldn't read the captions of "${video.title}": ${reason}`, { cause: err })
      }
      report(transcripts.size / source.videos.length)
    }
    if (![...transcripts.values()].some(Boolean)) {
      throw new GenerateError("NO_CAPTIONS", "None of these videos have captions, so there is nothing to build lessons from.")
    }
    return transcripts
  }

  /** The lesson with its notes. If the AI fails, only this lesson goes without. */
  private async finishLesson(lesson: PlannedLesson, position: number, courseTitle: string, transcript: string, models: LlmModel[]): Promise<GeneratedLesson> {
    const { videoId, startSeconds, endSeconds, title, summary, sourceQuality } = lesson
    const base = { position, videoId, startSeconds, endSeconds, title, summary, sourceQuality }
    const lines = sliceLines(transcript, startSeconds, endSeconds)
    if (!canHaveNotes(lesson) || !hasEnoughSpeech(lines)) return { ...base, notesStatus: "skipped", notes: null }
    try {
      const result = await writeLesson({ courseTitle, plannedTitle: title, startSeconds, endSeconds, lines, models, logger: this.config.logger })
      return { ...base, title: result.title, notesStatus: "written", notes: result.notes }
    } catch (err) {
      if (!(err instanceof LlmError)) throw err
      this.config.logger?.warn({ position, err: err.message }, "Lesson notes failed")
      return { ...base, notesStatus: "failed", notes: null }
    }
  }
}
