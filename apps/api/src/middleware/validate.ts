import type { NextFunction, Request, Response } from "express"
import type { ZodType } from "zod"

import { HttpError } from "../utils/httpError.js"

type Part = "body" | "query" | "params"

/** Validates and replaces req[part] with the parsed value; responds 400 with field issues on failure. */
export function validate(schema: ZodType, part: Part = "body") {
  return (req: Request, _res: Response, next: NextFunction) => {
    const result = schema.safeParse(req[part])
    if (!result.success) {
      const details = result.error.issues.map((i) => ({
        path: i.path.join("."),
        message: i.message,
      }))
      return next(new HttpError(400, "VALIDATION_ERROR", "Request validation failed", details))
    }
    // req.query is a getter in Express 5, so store parsed values on res.locals for query/params.
    if (part === "body") req.body = result.data
    else (_res.locals.validated ??= {})[part] = result.data
    next()
  }
}
