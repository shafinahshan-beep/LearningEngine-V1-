import express, { Router } from "express"

import * as courses from "../controllers/adminCourse.controller.js"
import * as videoController from "../controllers/video.controller.js"
import { requireAdmin } from "../middleware/auth.js"
import { validate } from "../middleware/validate.js"
import {
  adminListQuery,
  courseIdParams,
  generateBody,
  lessonParams,
  moduleParams,
  updateCourseBody,
  updateLessonBody,
  updateModuleBody,
} from "../validators/course.js"
import { manualTranscriptBody, youtubeIdParams } from "../validators/video.js"

/** Everything under /admin requires a valid admin JWT. */
export const adminRoutes = Router()

adminRoutes.use(...requireAdmin)

const id = validate(courseIdParams, "params")

adminRoutes.get("/stats", courses.stats)
adminRoutes.post("/courses/generate", validate(generateBody), courses.generate)
adminRoutes.get("/courses", validate(adminListQuery, "query"), courses.list)
adminRoutes.get("/courses/:id", id, courses.get)
adminRoutes.get("/courses/:id/insights", id, courses.insights)
adminRoutes.get("/courses/:id/build-log", id, courses.buildLog)
adminRoutes.post("/courses/:id/rebuild", id, courses.rebuild)
adminRoutes.patch("/courses/:id", id, validate(updateCourseBody), courses.update)
adminRoutes.patch("/courses/:id/publish", id, courses.publish)
adminRoutes.patch("/courses/:id/unpublish", id, courses.unpublish)
adminRoutes.delete("/courses/:id", id, courses.remove)
adminRoutes.patch("/courses/:id/modules/:moduleId", validate(moduleParams, "params"), validate(updateModuleBody), courses.updateModule)
adminRoutes.patch("/courses/:id/lessons/:lessonId", validate(lessonParams, "params"), validate(updateLessonBody), courses.updateLesson)
adminRoutes.post("/courses/:id/lessons/:lessonId/rewrite", validate(lessonParams, "params"), courses.rewriteLesson)
adminRoutes.post("/courses/:id/quizzes", id, courses.writeQuizzes)
adminRoutes.post("/courses/:id/lessons/:lessonId/quiz", validate(lessonParams, "params"), courses.writeQuiz)

adminRoutes.post(
  "/videos/:youtubeId/transcript",
  // A long video's subtitle file can be several MB; the global JSON limit is 1 MB.
  express.json({ limit: "10mb" }),
  validate(youtubeIdParams, "params"),
  validate(manualTranscriptBody),
  videoController.uploadTranscript
)
