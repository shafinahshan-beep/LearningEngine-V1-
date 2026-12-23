import type { Request, Response } from "express"
import { rateLimit } from "express-rate-limit"

import { isTest } from "../config/env.js"
import { fail } from "../utils/response.js"

const handler = (_req: Request, res: Response) =>
  fail(res, 429, "RATE_LIMITED", "Too many requests, slow down")

/** General limit for public read endpoints. */
export const publicLimiter = rateLimit({
  windowMs: 60_000,
  limit: 120,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skip: () => isTest,
  handler,
})

/** Strict limit on login attempts per IP. */
export const loginLimiter = rateLimit({
  windowMs: 15 * 60_000,
  limit: 10,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  skipSuccessfulRequests: true,
  skip: () => isTest,
  handler,
})

/** Student routes have their own counters, so learners can't use up the admin's sign-in tries or the public limit. */
const studentLimit = (windowMs: number, limit: number, skipSuccessfulRequests = false) =>
  rateLimit({ windowMs, limit, standardHeaders: "draft-8", legacyHeaders: false, skipSuccessfulRequests, skip: () => isTest, handler })

export const studentLimiter = studentLimit(60_000, 120)
/** Wrong passwords per IP. */
export const studentPasswordLimiter = studentLimit(15 * 60_000, 10, true)
/** Requests that send an email, per IP. */
export const studentEmailLimiter = studentLimit(15 * 60_000, 10)
/** New accounts per IP; roomy enough for a classroom behind one address. */
export const studentSignUpLimiter = studentLimit(60 * 60_000, 40)
