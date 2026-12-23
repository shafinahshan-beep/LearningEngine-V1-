/**
 * The model only proposes start times and titles; every rule about lesson boundaries is enforced
 * here, so a plan can never have gaps, overlaps, out-of-range timestamps or tiny lessons.
 */
import type { Chapter } from "@learning-engine/course-generator"

import { LESSON, PLANNING } from "./rules.js"
import type { PlannedLesson, PlanVideo, ProposedLesson, Window } from "./types.js"

type Draft = { title: string; summary: string; start: number }

/** Where to cut a long video into planning windows: evenly, moved onto a nearby chapter start. */
export function planningWindows(video: Pick<PlanVideo, "durationSeconds" | "chapters">): Window[] {
  const total = video.durationSeconds
  const count = Math.max(1, Math.round(total / PLANNING.windowSeconds))
  const cuts = [0]
  for (let i = 1; i < count; i++) {
    const even = Math.round((total * i) / count)
    const near = video.chapters
      .filter((c) => Math.abs(c.startSeconds - even) <= PLANNING.windowSnapSeconds)
      .sort((a, b) => Math.abs(a.startSeconds - even) - Math.abs(b.startSeconds - even))[0]
    const cut = near?.startSeconds ?? even
    if (cut > cuts.at(-1)! + LESSON.minSeconds && cut < total - LESSON.minSeconds) cuts.push(cut)
  }
  return cuts.map((from, i) => ({ from, to: cuts[i + 1] ?? total }))
}

/**
 * Turns proposed lessons into clean ones covering exactly `window`:
 * sorted, rounded, clamped into the window, snapped to nearby chapter starts, the first starting
 * at window.from, duplicates dropped, pieces under LESSON.minSeconds merged into a neighbour, and
 * each lesson ending where the next begins.
 */
export function repairPlan(
  proposed: ProposedLesson[],
  videoId: string,
  window: Window,
  chapters: Chapter[] = [],
  sourceQuality: PlannedLesson["sourceQuality"] = "transcript"
): PlannedLesson[] {
  const inWindow = chapters.filter((c) => c.startSeconds >= window.from && c.startSeconds < window.to)
  const clamp = (s: number) => Math.min(Math.max(window.from, Math.round(Number.isFinite(s) ? s : 0)), window.to - 1)
  const snap = (s: number) => {
    const near = inWindow
      .filter((c) => Math.abs(c.startSeconds - s) <= PLANNING.chapterSnapSeconds)
      .sort((a, b) => Math.abs(a.startSeconds - s) - Math.abs(b.startSeconds - s))[0]
    return near?.startSeconds ?? s
  }

  let drafts: Draft[] = proposed
    .map((p) => ({ title: p.title.trim(), summary: p.summary.trim(), start: snap(clamp(p.startSeconds)) }))
    .filter((d) => d.title)
    .sort((a, b) => a.start - b.start)

  if (!drafts.length) drafts = [{ title: "", summary: "", start: window.from }]
  drafts[0]!.start = window.from

  // Same start twice: keep the first.
  drafts = drafts.filter((d, i) => i === 0 || d.start !== drafts[i - 1]!.start)
  drafts = mergeShort(drafts, window.to)

  return drafts.map((d, i) => ({
    videoId,
    startSeconds: d.start,
    endSeconds: drafts[i + 1]?.start ?? window.to,
    title: d.title,
    summary: d.summary,
    sourceQuality,
  }))
}

/** Merges pieces shorter than LESSON.minSeconds into the lesson before (or, for the first, after) them. */
function mergeShort(drafts: Draft[], end: number): Draft[] {
  const length = (list: Draft[], i: number) => (list[i + 1]?.start ?? end) - list[i]!.start
  const out = [...drafts]
  // Interior and last pieces fold into the previous lesson: drop their start.
  for (let i = out.length - 1; i >= 1; i--) {
    if (length(out, i) < LESSON.minSeconds) out.splice(i, 1)
  }
  // A short first piece folds forward: the next lesson starts at the window start instead.
  while (out.length > 1 && length(out, 0) < LESSON.minSeconds) {
    const [first, second] = [out[0]!, out[1]!]
    out.splice(0, 2, { ...second, start: first.start })
  }
  return out
}

/** Splits one lesson into `parts` equal pieces ("Title (part 2 of 3)"). */
export function splitEvenly(lesson: PlannedLesson, parts: number): PlannedLesson[] {
  if (parts <= 1) return [lesson]
  const span = lesson.endSeconds - lesson.startSeconds
  const cuts = Array.from({ length: parts + 1 }, (_, i) => lesson.startSeconds + Math.round((span * i) / parts))
  return Array.from({ length: parts }, (_, i) => ({
    ...lesson,
    startSeconds: cuts[i]!,
    endSeconds: cuts[i + 1]!,
    title: `${lesson.title} (part ${i + 1} of ${parts})`,
  }))
}

/** Throws if lessons don't tile [from, to) exactly, in order. Used as a last safety check. */
export function assertTiles(lessons: PlannedLesson[], window: Window) {
  if (!lessons.length) throw new Error("plan has no lessons")
  if (lessons[0]!.startSeconds !== window.from) throw new Error(`plan starts at ${lessons[0]!.startSeconds}, not ${window.from}`)
  if (lessons.at(-1)!.endSeconds !== window.to) throw new Error(`plan ends at ${lessons.at(-1)!.endSeconds}, not ${window.to}`)
  lessons.forEach((l, i) => {
    if (l.endSeconds <= l.startSeconds) throw new Error(`lesson ${i + 1} has no length`)
    const next = lessons[i + 1]
    if (next && next.startSeconds !== l.endSeconds) throw new Error(`gap or overlap after lesson ${i + 1}`)
  })
}
