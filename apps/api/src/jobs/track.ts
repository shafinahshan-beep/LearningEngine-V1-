import { Types } from "mongoose"

import { Course, GenerationLog, GENERATION_STATES } from "../models/index.js"

type State = (typeof GENERATION_STATES)[number]

/**
 * Runs one pipeline step and records it in the build log, so the dashboard can show it live.
 * A step already finished by an earlier attempt is not run again: its saved result is returned.
 * That is what lets a retried or restarted build resume where it stopped.
 */
export async function step<T>(
  courseId: string,
  key: string,
  label: string,
  fn: () => Promise<T>,
  detail?: (result: T) => string
): Promise<T> {
  const done = await GenerationLog.findOne({ courseId, step: key, state: "done" }).lean()
  if (done) return done.result as T

  await GenerationLog.updateOne(
    { courseId, step: key },
    { $set: { label, state: "running", detail: "", startedAt: new Date(), finishedAt: null } },
    { upsert: true }
  )
  try {
    const result = await fn()
    await GenerationLog.updateOne(
      { courseId, step: key },
      { $set: { state: "done", detail: detail ? detail(result) : "", finishedAt: new Date(), result: result ?? null } }
    )
    return result
  } catch (err) {
    await GenerationLog.updateOne(
      { courseId, step: key },
      { $set: { state: "failed", detail: err instanceof Error ? err.message.slice(0, 500) : String(err), finishedAt: new Date() } }
    )
    throw err
  }
}

/** Records a step that finished without running through step() (e.g. a lesson whose notes failed but the build goes on). */
export async function logStep(courseId: string, key: string, label: string, state: "done" | "failed", detail: string) {
  await GenerationLog.updateOne(
    { courseId, step: key },
    { $set: { label, state, detail: detail.slice(0, 500), finishedAt: new Date() }, $setOnInsert: { startedAt: new Date() } },
    { upsert: true }
  )
}

export async function setGeneration(
  courseId: string,
  update: Partial<{ state: State; progress: number; stage: string; error: string | null; startedAt: Date; finishedAt: Date; warnings: string[] }>
) {
  const $set = Object.fromEntries(Object.entries(update).map(([k, v]) => [`generation.${k}`, v]))
  if (typeof update.progress === "number") $set["generation.progress"] = Math.max(0, Math.min(100, Math.round(update.progress)))
  await Course.updateOne({ _id: new Types.ObjectId(courseId) }, { $set })
}

/** Forget every step of a build (for a full regenerate). */
export async function clearLog(courseId: string) {
  await GenerationLog.deleteMany({ courseId })
}
