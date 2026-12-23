import type { NextFunction, Request, Response } from "express"
import mongoose from "mongoose"

import { isProd } from "../config/env.js"
import { QueueUnavailableError } from "../jobs/errors.js"
import { HttpError } from "../utils/httpError.js"
import { logger } from "../utils/logger.js"
import { fail } from "../utils/response.js"

function isDatabaseDown(err: unknown): boolean {
  if (!(err instanceof Error)) return false
  return err.name === "MongooseServerSelectionError" || err.name === "MongoNetworkError" || /buffering timed out|Client must be connected|connection .* closed/i.test(err.message)
}

export function notFound(req: Request, _res: Response, next: NextFunction) {
  next(HttpError.notFound(`No route for ${req.method} ${req.path}`))
}

/** Single place that turns any thrown error into the standard error envelope. */
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof HttpError) {
    return fail(res, err.status, err.code, err.message, err.details)
  }
  if (err instanceof mongoose.Error.ValidationError) {
    const details = Object.values(err.errors).map((e) => ({ path: e.path, message: e.message }))
    return fail(res, 400, "VALIDATION_ERROR", "Validation failed", details)
  }
  if (err instanceof mongoose.Error.CastError) {
    return fail(res, 400, "BAD_REQUEST", `Invalid value for ${err.path}`)
  }
  if (typeof err === "object" && err && "code" in err && err.code === 11000) {
    return fail(res, 409, "CONFLICT", "A record with these values already exists")
  }
  if (typeof err === "object" && err && "type" in err && err.type === "entity.too.large") {
    return fail(res, 413, "PAYLOAD_TOO_LARGE", "Request body is too large")
  }
  // Malformed JSON body from express.json()
  if (typeof err === "object" && err && "type" in err && err.type === "entity.parse.failed") {
    return fail(res, 400, "BAD_REQUEST", "Malformed JSON body")
  }

  if (err instanceof QueueUnavailableError) {
    logger.error({ err: err.cause, path: req.path }, "Job queue unavailable")
    return fail(res, 503, "QUEUE_UNAVAILABLE", "The job queue (Redis) is unavailable. Try again shortly.")
  }
  if (isDatabaseDown(err)) {
    logger.error({ err, path: req.path }, "Database unavailable")
    return fail(res, 503, "DATABASE_UNAVAILABLE", "The database is unavailable. Try again shortly.")
  }

  logger.error({ err, path: req.path }, "Unhandled error")
  const message = isProd || !(err instanceof Error) ? "Internal server error" : err.message
  return fail(res, 500, "INTERNAL_ERROR", message)
}
