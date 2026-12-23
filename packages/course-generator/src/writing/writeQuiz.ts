import { z } from "zod"

import { BadAnswer, generateJson, type LlmModel } from "../llm/index.js"
import type { GeneratorLogger } from "../logger.js"
import { clock } from "../utils/time.js"
import { QUIZ_SYSTEM } from "./prompts.js"
import { trimTranscript } from "./writeLesson.js"

/**
 * The model gives the right answer as text, not as a position: small models get positions wrong
 * and tend to put the right answer first. The choices are shuffled here instead.
 */
const quizSchema = z.object({
  questions: z
    .array(
      z.object({
        question: z.string().min(1).max(300),
        correct: z.string().min(1).max(200),
        wrong: z.array(z.string().min(1).max(200)).length(3),
        explanation: z.string().min(1).max(600),
      })
    )
    .min(3)
    .max(5),
})

export type QuizQuestion = { question: string; choices: string[]; answer: number; explanation: string }

/** Words that only make sense to someone reading the transcript, which learners never see. */
const ABOUT_THE_SOURCE = /\b(the|this) (transcript|speaker|narrator|lesson)\b/i

const clean = (s: string) => s.replace(/\s+/g, " ").trim()

function shuffle<T>(items: T[]): T[] {
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[out[i], out[j]] = [out[j]!, out[i]!]
  }
  return out
}

/** A short quiz for one lesson, written only from its own transcript slice. */
export async function writeQuiz(input: {
  courseTitle: string
  lessonTitle: string
  startSeconds: number
  lines: string
  models: LlmModel[]
  logger?: GeneratorLogger
}): Promise<{ questions: QuizQuestion[]; model: string }> {
  // Awkward wording is worth one more try, but not worth losing the quiz over.
  let askedToReword = false
  const { value, model } = await generateJson({
    system: QUIZ_SYSTEM,
    user: `Course: ${input.courseTitle}
Lesson title: ${input.lessonTitle}

Transcript:
${trimTranscript(input.lines)}`,
    schema: quizSchema,
    schemaName: "lesson_quiz",
    models: input.models,
    logger: input.logger,
    temperature: 0.3,
    label: `quiz ${clock(input.startSeconds)}`,
    check: ({ questions }) => {
      if (!askedToReword && ABOUT_THE_SOURCE.test(JSON.stringify(questions))) {
        askedToReword = true
        throw new BadAnswer('Don\'t mention "the transcript", "the speaker" or "the lesson" anywhere. Keep the same questions, but state the facts directly.')
      }
      return questions.map((q): QuizQuestion => {
        const correct = clean(q.correct)
        const choices = [correct, ...q.wrong.map(clean)]
        if (!clean(q.question) || choices.some((c) => !c)) throw new BadAnswer("A question or an answer is empty.")
        if (new Set(choices.map((c) => c.toLowerCase())).size !== choices.length) throw new BadAnswer(`"${clean(q.question)}" has the same answer twice.`)
        const shuffled = shuffle(choices)
        return { question: clean(q.question), choices: shuffled, answer: shuffled.indexOf(correct), explanation: clean(q.explanation) }
      })
    },
  })
  return { questions: value, model }
}
