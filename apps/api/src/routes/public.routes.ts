import { Router } from "express"

import * as controller from "../controllers/publicCourse.controller.js"
import { publicLimiter } from "../middleware/rateLimit.js"
import { validate } from "../middleware/validate.js"
import { courseRefParams, lessonRefParams, publicListQuery } from "../validators/course.js"
import { certificateParams } from "../validators/student.js"

/** Public, read-only routes. Only published courses are ever returned. */
export const publicRoutes = Router()

publicRoutes.use(publicLimiter)

publicRoutes.get("/categories", controller.categories)
publicRoutes.get("/courses", validate(publicListQuery, "query"), controller.list)
publicRoutes.get("/courses/:ref", validate(courseRefParams, "params"), controller.get)
publicRoutes.get("/courses/:ref/lessons/:position", validate(lessonRefParams, "params"), controller.lesson)
publicRoutes.get("/certificates/:code", validate(certificateParams, "params"), controller.certificate)
