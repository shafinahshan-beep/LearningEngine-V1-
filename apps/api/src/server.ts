import { env } from "./config/env.js"
import { createApp } from "./app.js"
import { connectMongo, disconnectMongo } from "./db/mongo.js"
import { connectRedis, disconnectRedis } from "./db/redis.js"
import { closeQueue } from "./jobs/queue.js"
import { startCourseWorker, stopWorker } from "./jobs/worker.js"
import { mailEnabled, mailSettled } from "./services/mail.service.js"
import { logger } from "./utils/logger.js"

async function main() {
  await connectMongo()
  await connectRedis()

  const worker = env.RUN_WORKER ? startCourseWorker() : null
  if (worker) logger.info("Course worker running in the API process")

  const server = createApp().listen(env.PORT, () => {
    logger.info(`Course service listening on http://localhost:${env.PORT}/api/v1`)
  })

  if (!mailEnabled()) logger.warn("SMTP_HOST is empty: learners can't reset a forgotten password")

  let stopping = false
  const shutdown = async (signal: string) => {
    if (stopping) return
    stopping = true
    logger.info({ signal }, "Shutting down")
    server.close()
    if (worker) await stopWorker(worker)
    await mailSettled()
    await closeQueue()
    await Promise.allSettled([disconnectMongo(), disconnectRedis()])
    process.exit(0)
  }
  process.on("SIGINT", () => void shutdown("SIGINT"))
  process.on("SIGTERM", () => void shutdown("SIGTERM"))
}

main().catch((err) => {
  logger.fatal({ err }, "Failed to start")
  process.exit(1)
})

process.on("unhandledRejection", (reason) => logger.error({ err: reason }, "Unhandled promise rejection"))
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception, exiting")
  process.exit(1)
})
