import { UnrecoverableError, Worker, type Job } from "bullmq"

import { env } from "../config/env.js"
import { SourceError } from "../providers/youtube/youtubeApi.js"
import { logger } from "../utils/logger.js"
import { buildCourse, type BuildDeps } from "./buildCourse.js"
import { COURSE_QUEUE, queueConnection, type BuildJobData } from "./queue.js"
import { BuildError } from "./errors.js"
import { setGeneration } from "./track.js"

const GENERIC = "Something went wrong while building this course. Rebuild to try again; finished steps are kept."

/** Errors we raise ourselves carry a message written for the admin; anything else stays generic (and is logged). */
function adminMessage(err: Error): string {
  if (err.name === "UnrecoverableError" || err instanceof BuildError || err instanceof SourceError) return err.message
  if (/stalled more than allowable limit/i.test(err.message)) return "The worker stopped twice while building this course. Rebuild to resume; finished steps are kept."
  return GENERIC
}

/** Closes the worker, waiting at most `ms` for the current step; an interrupted build resumes on the next start. */
export async function stopWorker(worker: Worker, ms = 10_000) {
  const graceful = worker.close().then(() => true)
  const timedOut = new Promise<boolean>((r) => setTimeout(() => r(false), ms).unref())
  if (!(await Promise.race([graceful, timedOut]))) await worker.close(true)
}

/** Starts the worker that builds courses. One course at a time: the LLM is the bottleneck. */
export function startCourseWorker(deps?: BuildDeps): Worker<BuildJobData> {
  const worker = new Worker<BuildJobData>(COURSE_QUEUE, (job) => buildCourse(job.data.courseId, deps), {
    connection: queueConnection(),
    prefix: env.QUEUE_PREFIX,
    concurrency: 1,
    // The lock is renewed every 30 s while a build runs; if the worker dies, another (or the same one after a
    // restart) picks the build up within about a minute and resumes it from the last finished step.
    lockDuration: 60_000,
    // A job whose worker died is put back in the queue; allow that twice (e.g. a restart during a deploy).
    maxStalledCount: 2,
  })

  worker.on("failed", async (job: Job<BuildJobData> | undefined, err: Error) => {
    if (!job) return
    const final = err instanceof UnrecoverableError || err.name === "UnrecoverableError" || job.attemptsMade >= (job.opts.attempts ?? 1)
    logger.warn({ courseId: job.data.courseId, attempt: job.attemptsMade, final, err: err.message }, "Course build failed")
    if (final) {
      await setGeneration(job.data.courseId, {
        state: "failed",
        stage: "Build failed",
        error: adminMessage(err),
        finishedAt: new Date(),
      })
    } else {
      await setGeneration(job.data.courseId, { stage: `Retrying after an error (attempt ${job.attemptsMade + 1}): ${err.message.slice(0, 200)}` })
    }
  })
  worker.on("completed", (job) => logger.info({ courseId: job.data.courseId, result: job.returnvalue }, "Course built"))
  worker.on("error", (err) => logger.error({ err: err.message }, "Course worker error"))
  return worker
}
