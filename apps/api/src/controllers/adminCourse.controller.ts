import type { Request, Response } from "express"
import type { z } from "zod"

import * as courses from "../services/course.service.js"
import * as generation from "../services/generation.service.js"
import { courseInsights } from "../services/insights.service.js"
import * as quizzes from "../services/quiz.service.js"
import { ok } from "../utils/response.js"
import type { adminListQuery, courseIdParams, generateBody, lessonParams, moduleParams } from "../validators/course.js"

const params = <T>(res: Response) => res.locals.validated.params as T
type Id = z.infer<typeof courseIdParams>

/** 202 for a new build; 200 when the link already has a course (returned instead of building twice). */
export async function generate(req: Request, res: Response) {
  const result = await generation.startGeneration(req.body as z.infer<typeof generateBody>)
  ok(res, result, result.status === "queued" ? 202 : 200)
}

export async function list(_req: Request, res: Response) {
  const { items, meta } = await courses.listAll(res.locals.validated.query as z.infer<typeof adminListQuery>)
  ok(res, items, 200, meta)
}

export const stats = async (_req: Request, res: Response) => ok(res, await courses.stats())
export const get = async (_req: Request, res: Response) => ok(res, await courses.getForReview(params<Id>(res).id))
export const insights = async (_req: Request, res: Response) => ok(res, await courseInsights(params<Id>(res).id))
export const buildLog = async (_req: Request, res: Response) => ok(res, await generation.buildStatus(params<Id>(res).id))
export const rebuild = async (_req: Request, res: Response) => ok(res, await generation.rebuild(params<Id>(res).id), 202)
export const update = async (req: Request, res: Response) => ok(res, await courses.updateCourse(params<Id>(res).id, req.body))
export const publish = async (_req: Request, res: Response) => ok(res, await courses.setPublished(params<Id>(res).id, true))
export const unpublish = async (_req: Request, res: Response) => ok(res, await courses.setPublished(params<Id>(res).id, false))
export const remove = async (_req: Request, res: Response) => ok(res, await courses.deleteCourse(params<Id>(res).id))

export async function updateModule(req: Request, res: Response) {
  const { id, moduleId } = params<z.infer<typeof moduleParams>>(res)
  ok(res, await courses.updateModule(id, moduleId, req.body))
}

export async function updateLesson(req: Request, res: Response) {
  const { id, lessonId } = params<z.infer<typeof lessonParams>>(res)
  ok(res, await courses.updateLesson(id, lessonId, req.body))
}

export const writeQuizzes = async (_req: Request, res: Response) => ok(res, await quizzes.writeMissingQuizzes(params<Id>(res).id), 202)

export async function writeQuiz(_req: Request, res: Response) {
  const { id, lessonId } = params<z.infer<typeof lessonParams>>(res)
  ok(res, await quizzes.writeQuizAgain(id, lessonId), 202)
}

export async function rewriteLesson(_req: Request, res: Response) {
  const { id, lessonId } = params<z.infer<typeof lessonParams>>(res)
  ok(res, await generation.rewriteLesson(id, lessonId), 202)
}
