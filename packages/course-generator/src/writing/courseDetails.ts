import { z } from "zod"

import { COURSE_LEVELS } from "../levels.js"
import { generateJson, LlmError, type LlmModel } from "../llm/index.js"
import type { GeneratorLogger } from "../logger.js"
import { MAX_OUTLINE_CHARS } from "../planning/rules.js"
import { COURSE_SYSTEM } from "./prompts.js"

const detailsSchema = z.object({
  title: z.string().min(1).max(150),
  description: z.string().max(600),
  overview: z.string().max(2500),
  targetAudience: z.string().max(400),
  level: z.enum(COURSE_LEVELS),
  prerequisites: z.array(z.string().min(1).max(200)).max(8),
  learningObjectives: z.array(z.string().min(1).max(250)).max(10),
})

export type CourseDetails = z.infer<typeof detailsSchema>

/** Course-level text from its modules and lessons. Null if every model fails (the course still works). */
export async function writeCourseDetails(input: {
  sourceTitle: string
  sourceDescription: string
  modules: { title: string; lessons: { title: string; summary: string }[] }[]
  models: LlmModel[]
  logger?: GeneratorLogger
}): Promise<{ details: CourseDetails; model: string } | null> {
  const outlineWith = (summaries: boolean) =>
    input.modules
      .map((m, i) => `Module ${i + 1}: ${m.title}\n${m.lessons.map((l) => `  - ${l.title}${summaries && l.summary ? `: ${l.summary}` : ""}`).join("\n")}`)
      .join("\n")
  const full = outlineWith(true)
  const outline = full.length <= MAX_OUTLINE_CHARS ? full : outlineWith(false)
  try {
    const { value, model } = await generateJson({
      system: COURSE_SYSTEM,
      user: `Tutorial title: ${input.sourceTitle}
Tutorial description (from YouTube, may contain links and promotion; ignore those):
${input.sourceDescription.slice(0, 1500)}

Outline:
${outline}`,
      schema: detailsSchema,
      schemaName: "course_details",
      models: input.models,
      logger: input.logger,
      label: "course details",
    })
    return { details: value, model }
  } catch (err) {
    if (err instanceof LlmError) return null
    throw err
  }
}
