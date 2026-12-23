import { z } from "zod"

const objectId = z.string().regex(/^[a-f0-9]{24}$/i, "Not a valid id")
const email = z.email("Enter a valid email address").max(254).transform((e) => e.toLowerCase())
/** bcrypt reads only the first 72 bytes, so anything longer would be silently cut. */
const newPassword = z
  .string()
  .min(8, "Use at least 8 characters")
  .refine((p) => Buffer.byteLength(p) <= 72, "Use a shorter password (up to 72 characters)")
const password = z.string().min(1, "Enter your password").max(200)

const name = z.string().trim().min(1, "Enter your name").max(80, "Use at most 80 characters")

export const signUpBody = z.object({ name, email, password: newPassword })
export const signInBody = z.object({ email, password })
export const changePasswordBody = z.object({ currentPassword: password, newPassword })
export const forgotPasswordBody = z.object({ email })
const token = z.string().regex(/^[A-Za-z0-9_-]{20,100}$/, "This link is incomplete. Open it from the email again.")
export const resetPasswordBody = z.object({ token, password: newPassword })
export const confirmEmailBody = z.object({ token })
export const changeEmailBody = z.object({ email, password })
export const deleteAccountBody = z.object({ password })

export const certificateBody = z.object({ name })
export const certificateParams = z.object({ code: z.string().regex(/^[a-f0-9]{24}$/, "Not a valid certificate code") })

export const progressParams = z.object({ courseId: objectId })
/** Without `done`: the lesson was opened. With it: the lesson was marked finished or unfinished. */
export const progressBody = z.object({ lessonId: objectId, done: z.boolean().optional() })

/** Progress kept by the browser before signing in. Same shape as the API returns. */
export const mergeBody = z
  .record(objectId, z.object({ done: z.array(objectId).max(1000), last: objectId.nullable(), at: z.number().min(0) }))
  .refine((p) => Object.keys(p).length <= 200, "Too many courses")

export type ProgressMap = z.infer<typeof mergeBody>
