import type { Request, Response } from "express"
import type { z } from "zod"

import { clearSessionCookie, sessionToken, setSessionCookie } from "../middleware/student.js"
import * as certificates from "../services/certificate.service.js"
import * as progress from "../services/progress.service.js"
import * as students from "../services/student.service.js"
import { ok } from "../utils/response.js"
import type {
  certificateBody,
  changeEmailBody,
  changePasswordBody,
  confirmEmailBody,
  deleteAccountBody,
  forgotPasswordBody,
  ProgressMap,
  progressBody,
  progressParams,
  resetPasswordBody,
  signInBody,
  signUpBody,
} from "../validators/student.js"

export async function signUp(req: Request, res: Response) {
  const { student, token } = await students.signUp(req.body as z.infer<typeof signUpBody>)
  setSessionCookie(res, token)
  ok(res, student, 201)
}

export async function signIn(req: Request, res: Response) {
  const { email, password } = req.body as z.infer<typeof signInBody>
  const { student, token } = await students.signIn(email, password)
  setSessionCookie(res, token)
  ok(res, student)
}

export async function signOut(req: Request, res: Response) {
  const token = sessionToken(req)
  if (token) await students.signOut(token)
  clearSessionCookie(res)
  ok(res, null)
}

/** The signed-in student, or null. Being signed out is normal here, not an error. */
export function me(req: Request, res: Response) {
  ok(res, req.student ?? null)
}

export async function changePassword(req: Request, res: Response) {
  const { currentPassword, newPassword } = req.body as z.infer<typeof changePasswordBody>
  await students.changePassword(req.student!.id, req.studentToken!, currentPassword, newPassword)
  ok(res, null)
}

export function forgotPassword(req: Request, res: Response) {
  students.forgotPassword((req.body as z.infer<typeof forgotPasswordBody>).email)
  ok(res, null)
}

export async function resetPassword(req: Request, res: Response) {
  const body = req.body as z.infer<typeof resetPasswordBody>
  const { student, token } = await students.resetPassword(body.token, body.password)
  setSessionCookie(res, token)
  ok(res, student)
}

export async function confirmEmail(req: Request, res: Response) {
  ok(res, await students.confirmEmail((req.body as z.infer<typeof confirmEmailBody>).token))
}

export async function resendConfirmation(req: Request, res: Response) {
  await students.resendConfirmation(req.student!)
  ok(res, null)
}

export async function changeEmail(req: Request, res: Response) {
  const { email, password } = req.body as z.infer<typeof changeEmailBody>
  await students.changeEmail(req.student!.id, email, password)
  ok(res, null)
}

export async function deleteAccount(req: Request, res: Response) {
  await students.deleteAccount(req.student!.id, (req.body as z.infer<typeof deleteAccountBody>).password)
  clearSessionCookie(res)
  ok(res, null)
}

export async function getProgress(req: Request, res: Response) {
  ok(res, await progress.getProgress(req.student!.id))
}

export async function recordLesson(req: Request, res: Response) {
  const { courseId } = res.locals.validated.params as z.infer<typeof progressParams>
  const { lessonId, done } = req.body as z.infer<typeof progressBody>
  await progress.recordLesson(req.student!.id, courseId, lessonId, done)
  ok(res, null)
}

export async function mergeProgress(req: Request, res: Response) {
  ok(res, await progress.mergeProgress(req.student!.id, req.body as ProgressMap))
}

export async function listCertificates(req: Request, res: Response) {
  ok(res, await certificates.listCertificates(req.student!.id))
}

export async function issueCertificate(req: Request, res: Response) {
  const { courseId } = res.locals.validated.params as z.infer<typeof progressParams>
  ok(res, await certificates.issueCertificate(req.student!.id, courseId, (req.body as z.infer<typeof certificateBody>).name))
}
