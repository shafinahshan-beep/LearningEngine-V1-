import type { NextFunction, Request, Response } from "express"

import type { AdminRole } from "../models/index.js"
import { verifyToken, type TokenPayload } from "../services/auth.service.js"
import { HttpError } from "../utils/httpError.js"

declare global {
  namespace Express {
    interface Request {
      admin?: TokenPayload
    }
  }
}

/** Requires a valid `Authorization: Bearer <jwt>` header. */
export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization
  if (!header?.startsWith("Bearer ")) return next(HttpError.unauthorized())
  try {
    req.admin = verifyToken(header.slice("Bearer ".length).trim())
    next()
  } catch {
    next(HttpError.unauthorized("Invalid or expired token"))
  }
}

/** Requires one of the given roles. Use after requireAuth. */
export function requireRole(...roles: AdminRole[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!req.admin) return next(HttpError.unauthorized())
    if (!roles.includes(req.admin.role)) return next(HttpError.forbidden())
    next()
  }
}

export const requireAdmin = [requireAuth, requireRole("admin")]
