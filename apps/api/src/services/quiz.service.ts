import { canHaveNotes } from "@learning-engine/course-generator"

import { withQueue } from "../jobs/queue.js"
import { Course, Lesson } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"
import { logger } from "../utils/logger.js"
import { isBuildRunning } from "./generation.service.js"

/** One live job per lesson: BullMQ ignores a second job with the same id, and finished ones are removed. */
const jobId = (lessonId: string) => `quiz-${lessonId}`

async function enqueue(courseId: string, lessonIds: string[]) {
  const filter = { _id: { $in: lessonIds } }
  await Lesson.updateMany(filter, { $set: { quizJob: "queued" } })
  try {
    await withQueue((q) =>
      q.addBulk(
        lessonIds.map((lessonId) => ({
          name: "quiz",
          data: { courseId, lessonId },
          // Jobs without a priority run first, so a course build never waits behind a pile of quizzes.
          opts: { jobId: jobId(lessonId), priority: 10, removeOnComplete: true, removeOnFail: true },
        }))
      )
    )
  } catch (err) {
    await Lesson.updateMany(filter, { $set: { quizJob: "failed" } })
    throw err
  }
  return { queued: lessonIds.length }
}

async function checkCourse(courseId: string) {
  if (!(await Course.exists({ _id: courseId }))) throw HttpError.notFound("Course not found")
  if (await isBuildRunning(courseId)) throw HttpError.conflict("This course is being built right now; try again when the build finishes")
}

/** Writes a quiz for every lesson that has a transcript and no quiz yet. Existing quizzes are never touched. */
export async function writeMissingQuizzes(courseId: string) {
  await checkCourse(courseId)
  const lessons = await Lesson.find({
    courseId,
    sourceQuality: { $ne: "metadata-only" },
    notesStatus: { $ne: "skipped" },
    quizJob: { $ne: "queued" },
    "quiz.0": { $exists: false },
  })
    .sort({ position: 1 })
    .select("_id")
    .lean()
  if (!lessons.length) throw HttpError.conflict("Every lesson that can have a quiz already has one")
  return enqueue(courseId, lessons.map((l) => String(l._id)))
}

/** Writes one lesson's quiz, replacing the one it has. */
export async function writeQuizAgain(courseId: string, lessonId: string) {
  await checkCourse(courseId)
  const lesson = await Lesson.findOne({ _id: lessonId, courseId }).select("sourceQuality").lean()
  if (!lesson) throw HttpError.notFound("Lesson not found")
  if (!canHaveNotes(lesson)) throw HttpError.badRequest("This lesson has no transcript to write a quiz from")
  return enqueue(courseId, [lessonId])
}

/** Quizzes marked as queued whose job no longer exists (Redis lost it) are marked failed, so they can be asked for again. */
export async function settleLostQuizJobs(courseId: string) {
  const waiting = await Lesson.find({ courseId, quizJob: "queued" }).select("_id").lean()
  if (!waiting.length) return
  try {
    const jobs = await withQueue((q) => Promise.all(waiting.map((l) => q.getJob(jobId(String(l._id))))))
    const lost = waiting.filter((_, i) => !jobs[i]).map((l) => l._id)
    // A job that finished a moment ago has already changed its lesson, so this filter leaves that one alone.
    if (lost.length) await Lesson.updateMany({ _id: { $in: lost }, quizJob: "queued" }, { $set: { quizJob: "failed" } })
  } catch (err) {
    // The course must open even when Redis is down.
    logger.warn({ courseId, err: err instanceof Error ? err.message : String(err) }, "Couldn't check quiz jobs")
  }
}
