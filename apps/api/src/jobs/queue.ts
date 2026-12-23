import { Queue, type ConnectionOptions } from "bullmq"

import { env } from "../config/env.js"
import { QueueUnavailableError } from "./errors.js"

export const COURSE_QUEUE = "course-generation"
/** With a lessonId the job (named "quiz") writes that lesson's quiz; without one (named "build") it builds the course. */
export type BuildJobData = { courseId: string; lessonId?: string }

/** BullMQ wants plain connection options (it creates and manages its own connections). */
export function queueConnection(): ConnectionOptions {
  const url = new URL(env.REDIS_URL)
  return {
    host: url.hostname,
    port: Number(url.port || 6379),
    username: url.username || undefined,
    password: url.password ? decodeURIComponent(url.password) : undefined,
    db: url.pathname.length > 1 ? Number(url.pathname.slice(1)) : 0,
    tls: url.protocol === "rediss:" ? {} : undefined,
    maxRetriesPerRequest: null,
  }
}

let queue: Queue<BuildJobData> | null = null

/**
 * The queue used by the API. Unlike the worker's connection it fails fast while Redis is down:
 * a request must get an error now, not hang and then quietly start a build when Redis returns.
 */
export function courseQueue(): Queue<BuildJobData> {
  queue ??= new Queue<BuildJobData>(COURSE_QUEUE, {
    connection: { ...queueConnection(), enableOfflineQueue: false, maxRetriesPerRequest: 1, connectTimeout: 5_000 },
    prefix: env.QUEUE_PREFIX,
    defaultJobOptions: {
      // Each retry resumes from the last finished step, so retries are cheap.
      attempts: 3,
      backoff: { type: "exponential", delay: 15_000 },
      removeOnComplete: { count: 200 },
      removeOnFail: { count: 500 },
    },
  })
  // Without a listener a connection error would be thrown as an unhandled 'error' event.
  if (queue.listenerCount("error") === 0) queue.on("error", () => {})
  return queue
}

/** Runs a queue operation, turning a Redis outage into QueueUnavailableError. */
export async function withQueue<T>(fn: (q: Queue<BuildJobData>) => Promise<T>): Promise<T> {
  try {
    return await fn(courseQueue())
  } catch (err) {
    const msg = err instanceof Error ? err.message : ""
    if (/enableOfflineQueue|Connection is closed|ECONNREFUSED|ETIMEDOUT|ENOTFOUND|getaddrinfo|Reached the max retries|connect ETIMEDOUT/i.test(msg)) {
      throw new QueueUnavailableError(err)
    }
    throw err
  }
}

export async function closeQueue() {
  await queue?.close()
  queue = null
}
