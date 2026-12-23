import { z } from "zod"

import { BadAnswer, generateJson, LlmError, mapLimit, type LlmModel } from "../llm/index.js"
import type { GeneratorLogger } from "../logger.js"
import { clock, parseTimestamp } from "../utils/time.js"
import { lineSeconds, sliceLines } from "../utils/transcriptLines.js"
import { PLAN_SYSTEM } from "./prompts.js"
import { assertTiles, planningWindows, repairPlan, splitEvenly } from "./repair.js"
import { LESSON, minLessonsFor } from "./rules.js"
import type { PlannedLesson, PlanVideo, ProposedLesson, Window } from "./types.js"

const planSchema = z.object({
  lessons: z
    .array(
      z.object({
        title: z.string().min(1).max(120),
        summary: z.string().max(600),
        start: z.string().max(12),
        firstWords: z.string().max(200),
      })
    )
    .min(1)
    .max(60),
})

export type PlanStats = {
  /** Model ids that produced accepted plans. */
  models: string[]
  /** Windows planned without the LLM (every model failed). */
  fallbackWindows: number
  /** Lessons that were still too long and were split evenly. */
  evenSplits: number
}

export type VideoPlan = { lessons: PlannedLesson[]; stats: PlanStats }

type Options = {
  courseTitle: string
  models: LlmModel[]
  useLlm?: boolean
  /** Parts of the video planned at the same time. */
  concurrency?: number
  logger?: GeneratorLogger
}

/**
 * Splits one video into lessons.
 *  - With a transcript: plan ~15-minute windows with the LLM (in parallel), re-plan the topics that
 *    a window's edge cut in two and any lesson that is still too long, and split evenly as a last resort.
 *  - Without one: cut on chapters (or evenly) and mark the lessons "metadata-only".
 * Every result tiles the whole video with no gaps or overlaps.
 */
export async function planVideo(video: PlanVideo, lines: string, opts: Options): Promise<VideoPlan> {
  const whole: Window = { from: 0, to: video.durationSeconds }
  const stats: PlanStats = { models: [], fallbackWindows: 0, evenSplits: 0 }
  const concurrency = opts.concurrency ?? 2

  if (!lines.trim()) {
    const lessons = enforceMaxLength(metadataOnlyPlan(video, whole), stats)
    assertTiles(lessons, whole)
    return { lessons, stats }
  }

  if (video.durationSeconds < LESSON.singleLessonSeconds) {
    const [lesson] = await planWindowOrFallback(video, lines, whole, opts, stats)
    const single = { ...lesson!, startSeconds: 0, endSeconds: video.durationSeconds }
    return { lessons: [single], stats }
  }

  const windows = planningWindows(video)
  const perWindow = await mapLimit(windows, concurrency, (w) => planWindowOrFallback(video, lines, w, opts, stats))

  // The LLM was unavailable for every window: cut the whole video on its chapters (or evenly) in
  // one go, so chapters aren't split at arbitrary window boundaries.
  if (stats.fallbackWindows === windows.length) {
    const lessons = enforceMaxLength(fallbackPlan(video, whole, "transcript"), stats)
    assertTiles(lessons, whole)
    return { lessons, stats }
  }

  // Each of these gets one focused re-plan over just its own range.
  const replanned = await mapLimit(joinAcrossWindows(perWindow, video), concurrency, async (group) => {
    const range = { from: group[0]!.startSeconds, to: group.at(-1)!.endSeconds }
    if (group.length === 1 && range.to - range.from <= LESSON.replanSeconds) return group
    return replan(video, lines, range, opts, group)
  })
  // Small models tend to follow every short chapter; join very short neighbours.
  let lessons = repairPlan(groupChapters(replanned.flat().map(toProposed), whole.to), video.youtubeId, whole, video.chapters)
  lessons = enforceMaxLength(lessons, stats)
  assertTiles(lessons, whole)
  return { lessons, stats }
}

const toProposed = (l: PlannedLesson): ProposedLesson => ({ title: l.title, summary: l.summary, startSeconds: l.startSeconds })

/**
 * A window ends at a set time, usually in the middle of a topic, which leaves half of it on each
 * side. Puts those two halves in one group, to be planned again together; every other lesson is a
 * group of its own. A window that ends on a chapter start already ends between topics.
 */
function joinAcrossWindows(perWindow: PlannedLesson[][], video: PlanVideo): PlannedLesson[][] {
  const chapterStarts = new Set(video.chapters.map((c) => c.startSeconds))
  const groups: PlannedLesson[][] = []
  for (const lessons of perWindow) {
    lessons.forEach((lesson, i) => {
      const cutsTopic = i === 0 && groups.length > 0 && !chapterStarts.has(lesson.startSeconds)
      if (cutsTopic) groups.at(-1)!.push(lesson)
      else groups.push([lesson])
    })
  }
  return groups
}

/** Plans one stretch again. If the AI fails, what was planned before is still a complete plan. */
async function replan(video: PlanVideo, lines: string, range: Window, opts: Options, before: PlannedLesson[]): Promise<PlannedLesson[]> {
  if (opts.useLlm === false) return before
  try {
    return (await planWindow(video, lines, range, opts)).value
  } catch (err) {
    if (!(err instanceof LlmError)) throw err
    opts.logger?.warn({ video: video.youtubeId, range, err: err.message }, "Planning a stretch again failed; kept the first plan")
    return before
  }
}

/** Any lesson still over the maximum is split into equal parts. */
function enforceMaxLength(lessons: PlannedLesson[], stats: PlanStats): PlannedLesson[] {
  return lessons.flatMap((l) => {
    const span = l.endSeconds - l.startSeconds
    if (span <= LESSON.maxSeconds) return [l]
    stats.evenSplits++
    return splitEvenly(l, minLessonsFor(span))
  })
}

async function planWindowOrFallback(
  video: PlanVideo,
  lines: string,
  window: Window,
  opts: Options,
  stats: PlanStats
): Promise<PlannedLesson[]> {
  if (opts.useLlm !== false) {
    try {
      const { value, model } = await planWindow(video, lines, window, opts)
      if (!stats.models.includes(model)) stats.models.push(model)
      return value
    } catch (err) {
      if (!(err instanceof LlmError)) throw err
      opts.logger?.warn({ video: video.youtubeId, window, err: err.message }, "Planning fell back to chapters/even split")
    }
  }
  stats.fallbackWindows++
  return fallbackPlan(video, window, "transcript")
}

function planWindow(video: PlanVideo, lines: string, window: Window, opts: Options) {
  const whole = window.from === 0 && window.to === video.durationSeconds
  const chapters = video.chapters.filter((c) => c.startSeconds >= window.from && c.startSeconds < window.to)
  const atLeast = minLessonsFor(window.to - window.from)
  const expected = Math.max(atLeast, Math.round((window.to - window.from) / LESSON.typicalSeconds))
  const part = whole
    ? `This is the whole video (${clock(video.durationSeconds)} long). The first lesson starts at ${clock(0)}.`
    : `This is one part of the video, from ${clock(window.from)} to ${clock(window.to)}. Split only this part. The first lesson starts at ${clock(window.from)}.`
  const windowLines = sliceLines(lines, window.from, window.to)

  const user = `Course: ${opts.courseTitle}
Video: ${video.title}
${part}
${expected === 1 ? "Expect 1 lesson." : `Expect about ${expected} lessons, and make at least ${atLeast}.`}

Chapters:
${chapters.length ? chapters.map((c) => `[${clock(c.startSeconds)}] ${c.title}`).join("\n") : "(none)"}

Transcript:
${windowLines}`

  return generateJson({
    system: PLAN_SYSTEM,
    user,
    schema: planSchema,
    schemaName: "lesson_plan",
    models: opts.models,
    logger: opts.logger,
    label: `plan ${video.youtubeId} ${clock(window.from)}-${clock(window.to)}`,
    check: ({ lessons }) => {
      const proposed = lessons.map((l) => ({ title: l.title, summary: l.summary, startSeconds: resolveStart(l, windowLines) }))
      const unplaced = proposed.filter((p) => !Number.isFinite(p.startSeconds) || p.startSeconds < window.from - 5 || p.startSeconds >= window.to)
      if (unplaced.length > lessons.length / 2) {
        throw new BadAnswer(`Most start times are not inside ${clock(window.from)}-${clock(window.to)}. Copy each start from a transcript line.`)
      }
      // A later lesson starting right at the end means the model copied the end of the part instead
      // of reading the transcript. (A real topic near the end is fine: repair merges it if it's too short.)
      const atEnd = proposed.slice(1).filter((p) => p.startSeconds >= window.to - 10)
      if (atEnd.length) {
        throw new BadAnswer(
          `"${atEnd[0]!.title}" starts at the very end of this part. Each start must be the time of the transcript line where that topic actually begins.`
        )
      }
      return repairPlan(proposed, video.youtubeId, window, video.chapters)
    },
  })
}

const normalize = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim()

/**
 * Where a proposed lesson really starts. Models copy words far more reliably than they read
 * times, so the transcript line matching `firstWords` wins (the closest one to `start` if the
 * words appear more than once); otherwise the copied `start` time; otherwise NaN.
 */
export function resolveStart(lesson: { start: string; firstWords: string }, windowLines: string): number {
  const stated = parseTimestamp(lesson.start.replace(/^\[|\]$/g, "")) ?? Number.NaN
  const words = normalize(lesson.firstWords).split(" ").slice(0, 8).join(" ")
  if (words.split(" ").length >= 3) {
    const matches = windowLines
      .split("\n")
      .map((line) => ({ at: lineSeconds(line), text: normalize(line.replace(/^\[[^\]]*\]/, "")) }))
      .filter((l): l is { at: number; text: string } => l.at !== null && (l.text.includes(words) || words.includes(l.text) && l.text.length > 15))
    if (matches.length) {
      if (!Number.isFinite(stated)) return matches[0]!.at
      return matches.reduce((best, m) => (Math.abs(m.at - stated) < Math.abs(best.at - stated) ? m : best)).at
    }
  }
  return stated
}

/** Without the LLM: lessons on chapter starts if there are chapters, otherwise equal parts. */
export function fallbackPlan(video: PlanVideo, window: Window, sourceQuality: PlannedLesson["sourceQuality"]): PlannedLesson[] {
  const chapters = video.chapters.filter((c) => c.startSeconds >= window.from && c.startSeconds < window.to)
  if (chapters.length) {
    const proposed = chapters.map((c) => ({ title: c.title, summary: "", startSeconds: c.startSeconds }))
    if (proposed[0]!.startSeconds > window.from) {
      // The window starts mid-chapter: continue that chapter rather than inventing a title.
      const current = video.chapters.filter((c) => c.startSeconds < window.from).at(-1)
      proposed.unshift({ title: current ? `${current.title} (continued)` : video.title, summary: "", startSeconds: window.from })
    }
    return repairPlan(groupChapters(proposed, window.to), video.youtubeId, window, video.chapters, sourceQuality)
  }
  const span = window.to - window.from
  const base: PlannedLesson = {
    videoId: video.youtubeId,
    startSeconds: window.from,
    endSeconds: window.to,
    title: video.title,
    summary: "",
    sourceQuality,
  }
  return splitEvenly(base, minLessonsFor(span))
}

/**
 * Some chapters (and small models' lessons) are too short for a topic. Joins neighbours into one lesson
 * until it is long enough to stand alone, never past the target maximum.
 * Titles: "Lists · List Functions"; four or more: "Lists and 3 more". Summaries are joined.
 */
export function groupChapters(chapters: ProposedLesson[], end: number): ProposedLesson[] {
  const min = LESSON.joinSeconds
  const max = LESSON.targetMaxMinutes * 60
  const groups: ProposedLesson[][] = []
  chapters.forEach((c, i) => {
    const group = groups.at(-1)
    const groupStart = group?.[0]!.startSeconds ?? 0
    const nextStart = chapters[i + 1]?.startSeconds ?? end
    if (group && c.startSeconds - groupStart < min && nextStart - groupStart <= max) group.push(c)
    else groups.push([c])
  })
  return groups.map((g) => ({
    title: g.length <= 3 ? g.map((c) => c.title).join(" · ") : `${g[0]!.title} and ${g.length - 1} more`,
    summary: g.map((c) => c.summary).filter(Boolean).join(" "),
    startSeconds: g[0]!.startSeconds,
  }))
}

/** A video without a transcript: structure from chapters or length only, and nothing invented. */
function metadataOnlyPlan(video: PlanVideo, whole: Window): PlannedLesson[] {
  return fallbackPlan(video, whole, "metadata-only")
}
