import { createHash, randomBytes } from "node:crypto"

import { Progress, Student, StudentSession } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"
import { hashPassword, passwordMatches } from "./auth.service.js"

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000

export type StudentView = { id: string; name: string; email: string }
type StudentRecord = { id: string; name: string; email: string }

const view = (s: StudentRecord): StudentView => ({ id: s.id, name: s.name, email: s.email })
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")

async function openSession(studentId: string) {
  const token = randomBytes(32).toString("base64url")
  await StudentSession.create({ studentId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_MS) })
  return token
}

export async function signUp(input: { name: string; email: string; password: string }) {
  const taken = () => HttpError.conflict("There is already an account with this email. Sign in instead.")
  if (await Student.exists({ email: input.email })) throw taken()
  let student
  try {
    student = await Student.create({ name: input.name, email: input.email, passwordHash: await hashPassword(input.password) })
  } catch (err) {
    // Two sign-ups with the same email at once: the unique index lets only one through.
    if (typeof err === "object" && err && "code" in err && err.code === 11000) throw taken()
    throw err
  }
  return { student: view(student), token: await openSession(student.id) }
}

export async function signIn(email: string, password: string) {
  const student = await Student.findOne({ email }).select("+passwordHash")
  const valid = await passwordMatches(password, student?.passwordHash)
  if (!student || !valid) throw HttpError.unauthorized("Wrong email or password")
  return { student: view(student), token: await openSession(student.id) }
}

/** The student this session token belongs to, or null if it is unknown, ended or expired. */
export async function findBySession(token: string): Promise<StudentView | null> {
  const session = await StudentSession.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } }).lean()
  if (!session) return null
  const student = await Student.findById(session.studentId)
  return student ? view(student) : null
}

export async function signOut(token: string) {
  await StudentSession.deleteOne({ tokenHash: hashToken(token) })
}

async function confirmPassword(studentId: string, password: string) {
  const student = await Student.findById(studentId).select("+passwordHash")
  // 403, not 401: the session is fine, so the site must not treat the student as signed out.
  if (!student || !(await passwordMatches(password, student.passwordHash))) {
    throw new HttpError(403, "WRONG_PASSWORD", "That isn't your current password")
  }
  return student
}

/** Changes the password and signs out every other browser. */
export async function changePassword(studentId: string, currentToken: string, currentPassword: string, newPassword: string) {
  const student = await confirmPassword(studentId, currentPassword)
  student.passwordHash = await hashPassword(newPassword)
  await student.save()
  await StudentSession.deleteMany({ studentId, tokenHash: { $ne: hashToken(currentToken) } })
}

export async function deleteAccount(studentId: string, password: string) {
  const student = await confirmPassword(studentId, password)
  await Promise.all([StudentSession.deleteMany({ studentId }), Progress.deleteMany({ studentId })])
  await student.deleteOne()
}
