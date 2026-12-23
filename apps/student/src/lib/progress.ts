/**
 * What a learner has finished, as plain data. Courses and lessons are keyed by id, because slugs can
 * be edited. Regenerating a course gives its lessons new ids, so callers count only ids that still exist.
 */
export type CourseProgress = { done: string[]; last: string | null; at: number }
export type Progress = Record<string, CourseProgress>

const EMPTY: CourseProgress = { done: [], last: null, at: 0 }

/** Reads saved progress, dropping anything that isn't in the expected shape. */
export function parseProgress(raw: string | null): Progress {
  let data: unknown
  try {
    data = JSON.parse(raw ?? "{}")
  } catch {
    return {}
  }
  if (typeof data !== "object" || !data || Array.isArray(data)) return {}
  const out: Progress = {}
  for (const [id, v] of Object.entries(data as Record<string, Partial<CourseProgress> | null>)) {
    if (!v || !Array.isArray(v.done)) continue
    out[id] = {
      done: v.done.filter((d) => typeof d === "string"),
      last: typeof v.last === "string" ? v.last : null,
      at: typeof v.at === "number" ? v.at : 0,
    }
  }
  return out
}

/** Remembers the lesson being taken, so the course can be continued there. */
export function visitLesson(p: Progress, courseId: string, lessonId: string, now: number): Progress {
  return { ...p, [courseId]: { ...(p[courseId] ?? EMPTY), last: lessonId, at: now } }
}

export function markLesson(p: Progress, courseId: string, lessonId: string, done: boolean, now: number): Progress {
  const course = p[courseId] ?? EMPTY
  const others = course.done.filter((id) => id !== lessonId)
  return { ...p, [courseId]: { ...course, done: done ? [...others, lessonId] : others, at: now } }
}

/** The lesson to continue with: the last one opened if unfinished, else the next unfinished one. Null when all are done. */
export function resumeLesson<L extends { id: string }>(lessons: L[], course: CourseProgress | undefined): L | null {
  const done = new Set(course?.done)
  const from = Math.max(0, lessons.findIndex((l) => l.id === course?.last))
  return [...lessons.slice(from), ...lessons.slice(0, from)].find((l) => !done.has(l.id)) ?? null
}

/** Ids of the most recently taken courses, newest first. */
export function recentCourses(p: Progress, limit: number): string[] {
  return Object.entries(p)
    .sort(([, a], [, b]) => b.at - a.at)
    .slice(0, limit)
    .map(([id]) => id)
}

const ID = /^[a-f0-9]{24}$/i

/** The part of saved progress the API accepts, so one damaged entry can't block the rest. */
export function sendable(p: Progress): Progress {
  const ids = new Set(recentCourses(p, Infinity).filter((id) => ID.test(id)).slice(0, 200))
  return Object.fromEntries(
    Object.entries(p)
      .filter(([id]) => ids.has(id))
      .map(([id, c]) => [id, { done: c.done.filter((d) => ID.test(d)).slice(0, 1000), last: c.last && ID.test(c.last) ? c.last : null, at: Math.max(0, c.at) }])
  )
}
