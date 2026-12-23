import { Router } from "express"

import * as controller from "../controllers/student.controller.js"
import { studentLimiter, studentPasswordLimiter, studentSignUpLimiter } from "../middleware/rateLimit.js"
import { loadStudent, noStore, requireStudent, sameOriginOnly } from "../middleware/student.js"
import { validate } from "../middleware/validate.js"
import { changePasswordBody, deleteAccountBody, mergeBody, progressBody, progressParams, signInBody, signUpBody } from "../validators/student.js"

/** Learner accounts and progress. Signed in with a session cookie, never with an admin token. */
export const studentRoutes = Router()

studentRoutes.use(studentLimiter, noStore, sameOriginOnly)

studentRoutes.post("/signup", studentSignUpLimiter, validate(signUpBody), controller.signUp)
studentRoutes.post("/signin", studentPasswordLimiter, validate(signInBody), controller.signIn)
studentRoutes.post("/signout", controller.signOut)

studentRoutes.use(loadStudent)
studentRoutes.get("/me", controller.me)

studentRoutes.use(requireStudent)
studentRoutes.post("/password", studentPasswordLimiter, validate(changePasswordBody), controller.changePassword)
studentRoutes.delete("/account", studentPasswordLimiter, validate(deleteAccountBody), controller.deleteAccount)
studentRoutes.get("/progress", controller.getProgress)
studentRoutes.post("/progress/merge", validate(mergeBody), controller.mergeProgress)
studentRoutes.patch("/progress/:courseId", validate(progressParams, "params"), validate(progressBody), controller.recordLesson)
