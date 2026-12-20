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
