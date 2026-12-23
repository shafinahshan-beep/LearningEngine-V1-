import type { CookieOptions, NextFunction, Request, Response } from "express"

import { isProd } from "../config/env.js"
import { findBySession, SESSION_MS, type StudentView } from "../services/student.service.js"
import { HttpError } from "../utils/httpError.js"

declare global {
  namespace Express {
    interface Request {
      student?: StudentView
      studentToken?: string
    }
  }
}

const COOKIE = "learning-session"
/** Page scripts can't read it, other sites can't send it, and it only goes to the student routes. */
const options: CookieOptions = { httpOnly: true, sameSite: "lax", secure: isProd, path: "/api/v1/student" }

export const setSessionCookie = (res: Response, token: string) => res.cookie(COOKIE, token, { ...options, maxAge: SESSION_MS })
export const clearSessionCookie = (res: Response) => res.clearCookie(COOKIE, options)

export function sessionToken(req: Request): string | null {
  const match = req.headers.cookie?.match(new RegExp(`(?:^|;\\s*)${COOKIE}=([A-Za-z0-9_-]+)`))
  return match?.[1] ?? null
}

/** Attaches the signed-in student, if there is one. */
export async function loadStudent(req: Request, _res: Response, next: NextFunction) {
  const token = sessionToken(req)
  const student = token ? await findBySession(token) : null
  if (token && student) {
    req.student = student
    req.studentToken = token
  }
  next()
}

export function requireStudent(req: Request, _res: Response, next: NextFunction) {
  next(req.student ? undefined : HttpError.unauthorized("Sign in to continue"))
}

/** Refuses changes sent from other sites. SameSite=Lax already withholds the cookie; this also covers sibling subdomains. */
export function sameOriginOnly(req: Request, _res: Response, next: NextFunction) {
  const from = req.headers["sec-fetch-site"]
  const foreign = from === "cross-site" || from === "same-site"
  next(foreign && req.method !== "GET" && req.method !== "HEAD" ? HttpError.forbidden("This request came from another site") : undefined)
}

export function noStore(_req: Request, res: Response, next: NextFunction) {
  res.set("Cache-Control", "no-store")
  next()
}
