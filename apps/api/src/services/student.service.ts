import { createHash, randomBytes } from "node:crypto"

import { env } from "../config/env.js"
import { Certificate, EmailToken, Progress, Student, StudentSession } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"
import { hashPassword, passwordMatches } from "./auth.service.js"
import { inBackground, mailEnabled, mailer, sendInBackground } from "./mail.service.js"

export const SESSION_MS = 30 * 24 * 60 * 60 * 1000

const HOUR = 60 * 60 * 1000
/** Links per account, purpose and hour, so nobody can flood someone else's mailbox. */
const LINKS_PER_HOUR = 3

/** `unconfirmed`: the site should ask the student to confirm their address. Never true when it can't send email. */
export type StudentView = { id: string; name: string; email: string; unconfirmed: boolean }
type StudentRecord = { id: string; name: string; email: string; emailConfirmedAt?: Date | null }

const view = (s: StudentRecord): StudentView => ({ id: s.id, name: s.name, email: s.email, unconfirmed: mailEnabled() && !s.emailConfirmedAt })
const hashToken = (token: string) => createHash("sha256").update(token).digest("hex")

async function openSession(studentId: string) {
  const token = randomBytes(32).toString("base64url")
  await StudentSession.create({ studentId, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + SESSION_MS) })
  return token
}

const isDuplicate = (err: unknown) => typeof err === "object" && err !== null && "code" in err && err.code === 11000

/** A new link for this account, or null when it already got several in the last hour. */
async function createLink(studentId: string, purpose: "reset" | "confirm", email: string) {
  const now = Date.now()
  if ((await EmailToken.countDocuments({ studentId, purpose, createdAt: { $gt: new Date(now - HOUR) } })) >= LINKS_PER_HOUR) return null
  const token = randomBytes(32).toString("base64url")
  await EmailToken.create({
    studentId,
    purpose,
    email,
    tokenHash: hashToken(token),
    createdAt: new Date(now),
    expiresAt: new Date(now + (purpose === "reset" ? HOUR : 7 * 24 * HOUR)),
  })
  // After the #, so the token never reaches a server log or another site.
  return `${env.SITE_URL}/${purpose === "reset" ? "reset-password" : "confirm-email"}#${token}`
}

/** Takes a link's token out of use. Of two requests with the same token only one gets it. */
async function useLink(token: string, purpose: "reset" | "confirm") {
  const link = await EmailToken.findOneAndDelete({ tokenHash: hashToken(token), purpose, expiresAt: { $gt: new Date() } })
  const student = link && (await Student.findById(link.studentId))
  if (!link || !student) throw new HttpError(400, "LINK_INVALID", "This link has expired or was already used.")
  return { link, student }
}

const requireMail = () => {
  if (!mailEnabled()) throw new HttpError(409, "EMAIL_OFF", "This site can't send email yet, so this isn't available.")
}

// The student's name is left out of every email: anyone can sign up with someone else's address and any "name".

async function sendConfirmation(studentId: string, email: string) {
  const url = await createLink(studentId, "confirm", email)
  if (!url) return false
  sendInBackground({
    to: email,
    subject: "Confirm your email address",
    lines: ["Confirm that this is the email address for your Learning Engine account.", "The link works for 7 days. If you didn't ask for this, ignore this email."],
    link: { label: "Confirm email address", url },
  })
  return true
}

function tell(email: string, subject: string, what: string) {
  if (!mailEnabled()) return
  sendInBackground({
    to: email,
    subject,
    lines: [what, "If this wasn't you, reset your password now:"],
    link: { label: "Reset your password", url: `${env.SITE_URL}/forgot-password` },
  })
}

export async function signUp(input: { name: string; email: string; password: string }) {
  const taken = () => HttpError.conflict("There is already an account with this email. Sign in instead.")
  if (await Student.exists({ email: input.email })) throw taken()
  let student
  try {
    student = await Student.create({ name: input.name, email: input.email, passwordHash: await hashPassword(input.password) })
  } catch (err) {
    // Two sign-ups with the same email at once: the unique index lets only one through.
    if (isDuplicate(err)) throw taken()
    throw err
  }
  if (mailEnabled()) await sendConfirmation(student.id, student.email)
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
  await Promise.all([
    StudentSession.deleteMany({ studentId, tokenHash: { $ne: hashToken(currentToken) } }),
    EmailToken.deleteMany({ studentId }),
  ])
  tell(student.email, "Your password was changed", "The password of your Learning Engine account was just changed.")
}

/** Emails a reset link if the address has an account. The answer, and the time it takes, are the same either way. */
export function forgotPassword(email: string) {
  requireMail()
  inBackground("Reset your password", () => sendResetLink(email))
}

async function sendResetLink(email: string) {
  const student = await Student.findOne({ email })
  const url = student && (await createLink(student.id, "reset", email))
  if (!url) return
  await mailer.send({
    to: email,
    subject: "Reset your password",
    lines: ["Choose a new password for your Learning Engine account.", "The link works once, for one hour. If you didn't ask for this, ignore this email: your password stays the same."],
    link: { label: "Choose a new password", url },
  })
}

/** Sets a new password, signs out every browser, and signs this one in. Also stops an address change someone else started. */
export async function resetPassword(token: string, password: string) {
  const { student } = await useLink(token, "reset")
  student.passwordHash = await hashPassword(password)
  // Links are dropped when the address changes, so this one was read in the account's own mailbox.
  student.emailConfirmedAt ??= new Date()
  await student.save()
  await Promise.all([StudentSession.deleteMany({ studentId: student.id }), EmailToken.deleteMany({ studentId: student.id })])
  tell(student.email, "Your password was changed", "The password of your Learning Engine account was just changed.")
  return { student: view(student), token: await openSession(student.id) }
}

async function sendOrRefuse(studentId: string, email: string) {
  if (!(await sendConfirmation(studentId, email))) {
    throw HttpError.conflict("We've already sent you a few emails. Look in your spam folder, or try again in an hour.")
  }
}

export async function resendConfirmation(student: StudentView) {
  requireMail()
  await sendOrRefuse(student.id, student.email)
}

const emailTaken = () => new HttpError(409, "CONFLICT", "Another account already uses this email", [{ path: "email", message: "Another account already uses this email" }])

/** The new address counts only once its owner opens the link, so a typo can't lock anyone out. */
export async function changeEmail(studentId: string, email: string, password: string) {
  requireMail()
  const student = await confirmPassword(studentId, password)
  if (await Student.exists({ email, _id: { $ne: studentId } })) throw emailTaken()
  await sendOrRefuse(studentId, email)
  // Told now, not after the change: resetting the password still works from the old address and cancels it.
  if (email !== student.email) tell(student.email, "Your email address is being changed", `Someone signed in to your Learning Engine account asked to change its address to ${email}.`)
}

export async function confirmEmail(token: string) {
  const { link, student } = await useLink(token, "confirm")
  const before = student.email
  student.email = link.email
  student.emailConfirmedAt = new Date()
  try {
    await student.save()
  } catch (err) {
    if (isDuplicate(err)) throw emailTaken()
    throw err
  }
  // Links sent to the old address must stop working.
  await EmailToken.deleteMany({ studentId: student.id, ...(before === student.email && { purpose: "confirm" }) })
  return { email: student.email }
}

export async function deleteAccount(studentId: string, password: string) {
  const student = await confirmPassword(studentId, password)
  await Promise.all([StudentSession.deleteMany({ studentId }), EmailToken.deleteMany({ studentId }), Progress.deleteMany({ studentId }), Certificate.deleteMany({ studentId })])
  await student.deleteOne()
}
