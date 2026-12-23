import type { Request, Response } from "express"
import type { z } from "zod"

import { findCertificate } from "../services/certificate.service.js"
import * as courses from "../services/course.service.js"
import { ok } from "../utils/response.js"
import type { courseRefParams, lessonRefParams, publicListQuery } from "../validators/course.js"
import type { certificateParams } from "../validators/student.js"

/**
 * Published content changes rarely. Clients and CDNs may cache for a minute and serve a stale copy
 * for five more while refreshing; Express adds an ETag so unchanged responses come back as 304.
 * So a publish, edit or unpublish shows up on other services within about a minute.
 */
const cache = (res: Response) => res.set("Cache-Control", "public, max-age=60, stale-while-revalidate=300")

export async function list(_req: Request, res: Response) {
  const q = res.locals.validated.query as z.infer<typeof publicListQuery>
  const { items, meta } = await courses.listPublished(q)
  cache(res)
  ok(res, items, 200, meta)
}

export async function categories(_req: Request, res: Response) {
  const items = await courses.listPublishedCategories()
  cache(res)
  ok(res, items)
}

export async function get(_req: Request, res: Response) {
  const { ref } = res.locals.validated.params as z.infer<typeof courseRefParams>
  const course = await courses.getPublishedCourse(ref)
  cache(res)
  ok(res, course)
}

export async function lesson(_req: Request, res: Response) {
  const { ref, position } = res.locals.validated.params as z.infer<typeof lessonRefParams>
  const lesson = await courses.getPublishedLesson(ref, position)
  cache(res)
  ok(res, lesson)
}

/** Never cached: a certificate is gone the moment its owner deletes their account. */
export async function certificate(_req: Request, res: Response) {
  const { code } = res.locals.validated.params as z.infer<typeof certificateParams>
  res.set("Cache-Control", "no-store")
  ok(res, await findCertificate(code))
}
