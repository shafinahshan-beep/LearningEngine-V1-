import { z } from "zod"

import { COURSE_LEVELS, COURSE_STATUSES, GENERATION_STATES } from "../models/index.js"

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Not a valid id")
const text = (max: number) => z.string().trim().max(max)
const list = (max: number, itemMax = 300) => z.array(z.string().trim().min(1).max(itemMax)).max(max)

const paging = {
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().min(1).max(100).optional(),
  category: z.string().trim().min(1).max(60).optional(),
}

// ---- Public ----

export const publicListQuery = z.object({
  ...paging,
  level: z.enum(COURSE_LEVELS).optional(),
  language: z.string().trim().min(1).max(40).optional(),
})

/** A course is addressed by its slug or its id. */
export const courseRefParams = z.object({ ref: z.string().trim().min(1).max(120) })
export const lessonRefParams = courseRefParams.extend({ position: z.coerce.number().int().min(1) })

// ---- Admin ----

export const courseIdParams = z.object({ id: objectId })
export const moduleParams = courseIdParams.extend({ moduleId: objectId })
export const lessonParams = courseIdParams.extend({ lessonId: objectId })

export const adminListQuery = z.object({
  ...paging,
  status: z.enum(COURSE_STATUSES).optional(),
  state: z.enum(GENERATION_STATES).optional(),
})

export const generateBody = z.object({
  url: z.string().trim().min(1).max(500),
  title: text(200).min(1).optional(),
  category: text(60).min(1).optional(),
  level: z.enum(COURSE_LEVELS).optional(),
  language: text(40).min(1).optional(),
  regenerate: z.boolean().optional(),
})

export const updateCourseBody = z
  .object({
    title: text(200).min(1),
    slug: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, "Lowercase letters, digits and single dashes only").max(100),
    description: text(1000),
    overview: text(5000),
    targetAudience: text(500),
    level: z.enum(COURSE_LEVELS),
    language: text(40).min(1),
    category: text(60).min(1),
    thumbnailUrl: z.union([z.url().max(500), z.literal("")]),
    prerequisites: list(10),
    learningObjectives: list(12),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")

export const updateModuleBody = z
  .object({ title: text(150).min(1), description: text(1000), learningObjectives: list(8) })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")

const notesBody = z.object({
  overview: text(3000),
  sections: z
    .array(
      z.object({
        heading: text(150).min(1),
        bullets: z.array(text(600).min(1)).max(12),
        code: z.string().max(5000).nullable().optional(),
      })
    )
    .max(12),
  keyTerms: z.array(z.object({ term: text(100).min(1), definition: text(600).min(1) })).max(20),
  takeaways: z.array(text(400).min(1)).max(10),
})

const quizBody = z
  .array(
    z
      .object({
        question: text(300).min(1),
        choices: z.array(text(200).min(1)).min(2).max(6),
        answer: z.number().int().min(0),
        explanation: text(600),
      })
      .refine((q) => q.answer < q.choices.length, { path: ["answer"], message: "Pick one of the choices as the right answer" })
      .refine((q) => new Set(q.choices.map((c) => c.toLowerCase())).size === q.choices.length, { path: ["choices"], message: "Every choice must be different" })
  )
  .max(10)

export const updateLessonBody = z
  .object({
    title: text(200).min(1),
    summary: text(1000),
    notes: notesBody,
    quiz: quizBody,
    quizApproved: z.boolean(),
    startSeconds: z.number().int().min(0),
    endSeconds: z.number().int().min(1),
  })
  .partial()
  .refine((v) => Object.keys(v).length > 0, "Nothing to update")
