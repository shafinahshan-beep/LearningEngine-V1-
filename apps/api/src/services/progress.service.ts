import { Course, Lesson, Progress } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"
import type { ProgressMap } from "../validators/student.js"

/** Everything a student has done, by course id. */
export async function getProgress(studentId: string): Promise<ProgressMap> {
  const rows = await Progress.find({ studentId }).lean()
  return Object.fromEntries(
    rows.map((r) => [String(r.courseId), { done: (r.done ?? []).map(String), last: r.last ? String(r.last) : null, at: r.at.getTime() }])
  )
}

/** Records one lesson being opened (`done` left out), finished or un-finished. */
export async function recordLesson(studentId: string, courseId: string, lessonId: string, done?: boolean) {
  const [course, lesson] = await Promise.all([Course.exists({ _id: courseId, status: "published" }), Lesson.exists({ _id: lessonId, courseId })])
  if (!course || !lesson) throw HttpError.notFound("Lesson not found")
  if (done === false) {
    // Nothing to take away if the student has no progress here yet.
    await Progress.updateOne({ studentId, courseId }, { $set: { at: new Date() }, $pull: { done: lessonId } })
    return
  }
  const change =
    done === undefined ? { $set: { last: lessonId, at: new Date() } }
    : { $set: { at: new Date() }, $addToSet: { done: lessonId } }
  await upsert(studentId, courseId, change)
}

/**
 * Adds progress a browser kept before signing in. Finished lessons are combined, and the more recently
 * used side decides where to continue. Safe to repeat. Ids that aren't lessons are ignored,
 * so old ones from a regenerated course don't linger. Courses that are unpublished for now do count: the browser
 * drops its copy after this, and they may come back.
 */
export async function mergeProgress(studentId: string, incoming: ProgressMap): Promise<ProgressMap> {
  const lessons = await Lesson.find({ courseId: { $in: Object.keys(incoming) } }).select("courseId").lean()
  const lessonIds = new Map<string, Set<string>>()
  for (const l of lessons) {
    const key = String(l.courseId)
    if (!lessonIds.has(key)) lessonIds.set(key, new Set())
    lessonIds.get(key)!.add(String(l._id))
  }
  for (const [courseId, theirs] of Object.entries(incoming)) {
    const known = lessonIds.get(courseId)
    if (!known) continue
    const done = theirs.done.filter((id) => known.has(id))
    const last = theirs.last && known.has(theirs.last) ? theirs.last : null
    if (!done.length && !last) continue
    // A browser with a wrong clock must not win forever.
    const at = new Date(Math.min(theirs.at, Date.now()))
    await upsert(studentId, courseId, { $addToSet: { done: { $each: done } }, $setOnInsert: { last, at } })
    if (last) await Progress.updateOne({ studentId, courseId, at: { $lt: at } }, { $set: { last, at } })
  }
  return getProgress(studentId)
}

async function upsert(studentId: string, courseId: string, change: object) {
  const save = () => Progress.updateOne({ studentId, courseId }, change, { upsert: true })
  try {
    await save()
  } catch (err) {
    // Two first writes at once: the other one created the row, so this one now updates it.
    if (typeof err === "object" && err && "code" in err && err.code === 11000) await save()
    else throw err
  }
}

/** For a course that is deleted or rebuilt from scratch: its lesson ids are gone. */
export async function clearCourseProgress(courseId: string) {
  await Progress.deleteMany({ courseId })
}
