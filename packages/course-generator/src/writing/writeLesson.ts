import { z } from "zod"

import { generateJson, type LlmModel } from "../llm/index.js"
import type { GeneratorLogger } from "../logger.js"
import { clock } from "../utils/time.js"
import { NOTES_SYSTEM } from "./prompts.js"

const notesSchema = z.object({
  title: z.string().min(1).max(120),
  overview: z.string().min(1).max(1500),
  sections: z
    .array(
      z.object({
        heading: z.string().min(1).max(120),
        bullets: z.array(z.string().min(1).max(400)).min(1).max(8),
        code: z.string().max(3000).optional(),
      })
    )
    .min(1)
    .max(8),
  keyTerms: z.array(z.object({ term: z.string().min(1).max(80), definition: z.string().min(1).max(400) })).max(12),
  takeaways: z.array(z.string().min(1).max(300)).max(8),
})

export type LessonNotes = {
  overview: string
  sections: { heading: string; bullets: string[]; code: string | null }[]
  keyTerms: { term: string; definition: string }[]
  takeaways: string[]
}

export type WrittenLesson = { title: string; notes: LessonNotes; model: string }

/** Long lessons are trimmed to this many transcript characters to stay inside the model's context. */
const MAX_TRANSCRIPT_CHARS = 40_000
export const trimTranscript = (lines: string) => (lines.length > MAX_TRANSCRIPT_CHARS ? lines.slice(0, MAX_TRANSCRIPT_CHARS) + "\n[...]" : lines)

/** Notes (and a title checked against the content) for one lesson, written only from its own transcript slice. */
export async function writeLesson(input: {
  courseTitle: string
  plannedTitle: string
  startSeconds: number
  endSeconds: number
  lines: string
  models: LlmModel[]
  logger?: GeneratorLogger
}): Promise<WrittenLesson> {
  const { value, model } = await generateJson({
    system: NOTES_SYSTEM,
    user: `Course: ${input.courseTitle}
Planned lesson title: ${input.plannedTitle}
Lesson runs ${clock(input.startSeconds)} to ${clock(input.endSeconds)}.

Transcript:
${trimTranscript(input.lines)}`,
    schema: notesSchema,
    schemaName: "lesson_notes",
    models: input.models,
    logger: input.logger,
    temperature: 0.3,
    label: `notes ${clock(input.startSeconds)}`,
  })

  const clean = (s: string) => s.replace(/\s+/g, " ").trim()
  return {
    title: clean(value.title).replace(/^(lesson|part)\s*\d+[:.)-]?\s*/i, "") || input.plannedTitle,
    notes: {
      overview: clean(value.overview),
      sections: value.sections.map((s) => ({
        heading: clean(s.heading),
        bullets: s.bullets.map(clean).filter(Boolean),
        code: s.code?.trim() ? s.code.trim() : null,
      })),
      keyTerms: value.keyTerms.map((k) => ({ term: clean(k.term), definition: clean(k.definition) })),
      takeaways: value.takeaways.map(clean).filter(Boolean),
    },
    model,
  }
}
