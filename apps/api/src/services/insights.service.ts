import type { Types } from "mongoose"

import { Course, Lesson, Progress } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"

/** An unfinished learner counts as stopped after this many days without opening or marking a lesson. */
export const STOPPED_AFTER_DAYS = 14

type Row = { done?: unknown[] | null; last?: unknown; at: Date }

/**
 * How far learners got in one course. `lessonIds` are its current lessons, in order; ids of lessons that no
 * longer exist are ignored. Every learner is finished, still going or stopped, never two of them.
 */
export function summarize(lessonIds: string[], rows: Row[], now = Date.now()) {
  const index = new Map(lessonIds.map((id, i) => [id, i]))
  const lessons = lessonIds.map(() => ({ finished: 0, active: 0, stopped: 0 }))
  const totals = { learners: 0, finished: 0, active: 0, stopped: 0 }
  for (const row of rows) {
    const done = new Set((row.done ?? []).map((id) => index.get(String(id))).filter((i) => i !== undefined))
    const last = index.get(String(row.last))
    // Un-finishing the only lesson leaves an empty row behind.
    if (!done.size && last === undefined) continue
    totals.learners++
    for (const i of done) lessons[i]!.finished++
    if (done.size === lessonIds.length) {
      totals.finished++
      continue
    }
    // Same rule as the student site's Continue button: the last opened lesson if unfinished, else the next unfinished one.
    let at = last ?? 0
    while (done.has(at)) at = (at + 1) % lessonIds.length
    const state = now - row.at.getTime() > STOPPED_AFTER_DAYS * 86_400_000 ? "stopped" : "active"
    totals[state]++
    lessons[at]![state]++
  }
  return { ...totals, lessons }
}

export async function courseInsights(courseId: string) {
  const [course, lessons, rows] = await Promise.all([
    Course.exists({ _id: courseId }),
    Lesson.find({ courseId }).sort({ position: 1 }).select("title position").lean(),
    Progress.find({ courseId }).select("done last at").lean(),
  ])
  if (!course) throw HttpError.notFound("Course not found")
  const summary = summarize(lessons.map((l) => String(l._id)), rows)
  return {
    ...summary,
    stoppedAfterDays: STOPPED_AFTER_DAYS,
    lessons: lessons.map((l, i) => ({ id: String(l._id), position: l.position, title: l.title, ...summary.lessons[i]! })),
  }
}

/** Learner counts for a page of courses, by course id. */
export async function learnerCounts(courseIds: Types.ObjectId[]) {
  const filter = { courseId: { $in: courseIds } }
  const [lessons, rows] = await Promise.all([Lesson.find(filter).select("courseId").lean(), Progress.find(filter).select("courseId done last at").lean()])
  return new Map(
    courseIds.map(String).map((id) => {
      const { learners, finished } = summarize(
        lessons.filter((l) => String(l.courseId) === id).map((l) => String(l._id)),
        rows.filter((r) => String(r.courseId) === id)
      )
      return [id, { learners, finished }]
    })
  )
}
