import { Router } from "express"

import * as controller from "../controllers/student.controller.js"
import { studentEmailLimiter, studentLimiter, studentPasswordLimiter, studentSignUpLimiter } from "../middleware/rateLimit.js"
import { loadStudent, noStore, requireStudent, sameOriginOnly } from "../middleware/student.js"
import { validate } from "../middleware/validate.js"
import {
  certificateBody,
  changeEmailBody,
  changePasswordBody,
  confirmEmailBody,
  deleteAccountBody,
  forgotPasswordBody,
  mergeBody,
  progressBody,
  progressParams,
  resetPasswordBody,
  signInBody,
  signUpBody,
} from "../validators/student.js"

/** Learner accounts and progress. Signed in with a session cookie, never with an admin token. */
export const studentRoutes = Router()

studentRoutes.use(studentLimiter, noStore, sameOriginOnly)

studentRoutes.post("/signup", studentSignUpLimiter, validate(signUpBody), controller.signUp)
studentRoutes.post("/signin", studentPasswordLimiter, validate(signInBody), controller.signIn)
studentRoutes.post("/signout", controller.signOut)
studentRoutes.post("/password/forgot", studentEmailLimiter, validate(forgotPasswordBody), controller.forgotPassword)
studentRoutes.post("/password/reset", studentPasswordLimiter, validate(resetPasswordBody), controller.resetPassword)
studentRoutes.post("/email/confirm", studentPasswordLimiter, validate(confirmEmailBody), controller.confirmEmail)

studentRoutes.use(loadStudent)
studentRoutes.get("/me", controller.me)

studentRoutes.use(requireStudent)
studentRoutes.post("/password", studentPasswordLimiter, validate(changePasswordBody), controller.changePassword)
studentRoutes.post("/email", studentPasswordLimiter, studentEmailLimiter, validate(changeEmailBody), controller.changeEmail)
studentRoutes.post("/email/resend", studentEmailLimiter, controller.resendConfirmation)
studentRoutes.delete("/account", studentPasswordLimiter, validate(deleteAccountBody), controller.deleteAccount)
studentRoutes.get("/progress", controller.getProgress)
studentRoutes.post("/progress/merge", validate(mergeBody), controller.mergeProgress)
studentRoutes.patch("/progress/:courseId", validate(progressParams, "params"), validate(progressBody), controller.recordLesson)
studentRoutes.get("/certificates", controller.listCertificates)
studentRoutes.post("/certificates/:courseId", validate(progressParams, "params"), validate(certificateBody), controller.issueCertificate)
