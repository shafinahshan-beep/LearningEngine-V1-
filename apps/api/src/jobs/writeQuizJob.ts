import { UnrecoverableError } from "bullmq"
import { hasEnoughSpeech, sliceLines } from "@learning-engine/course-generator"

import { Course, Lesson } from "../models/index.js"
import { LlmError, type LlmModel } from "../providers/llm/index.js"
import { getTranscriptLines } from "../services/video.service.js"
import { writeQuiz } from "../services/writing/writeQuiz.js"

/**
 * Writes one lesson's quiz. It replaces the old one only when it succeeds, and starts unapproved.
 * Nothing is written if the lesson is gone, or its quiz was edited by hand in the meantime.
 */
export async function writeQuizJob(lessonId: string, models?: LlmModel[]) {
  const lesson = await Lesson.findOne({ _id: lessonId, quizJob: "queued" }).lean()
  const course = lesson && (await Course.findById(lesson.courseId).select("title").lean())
  if (!lesson || !course) return { questions: 0 }

  const lines = sliceLines(await getTranscriptLines(lesson.videoId), lesson.startSeconds, lesson.endSeconds)
  if (!hasEnoughSpeech(lines)) throw new UnrecoverableError("Too little speech in this lesson for a quiz")
  try {
    const { questions, model } = await writeQuiz({ courseTitle: course.title, lessonTitle: lesson.title, startSeconds: lesson.startSeconds, lines, models })
    await Lesson.updateOne({ _id: lessonId, quizJob: "queued" }, { $set: { quiz: questions, quizApproved: false, quizJob: "idle" } })
    return { questions: questions.length, model }
  } catch (err) {
    // Every model was already retried; doing it all again right away wouldn't help.
    if (err instanceof LlmError) throw new UnrecoverableError(err.message)
    throw err
  }
}

/** The AI gave up on this quiz. An older quiz, if there is one, stays as it was. */
export async function failQuiz(lessonId: string) {
  await Lesson.updateOne({ _id: lessonId, quizJob: "queued" }, { $set: { quizJob: "failed" } })
}
