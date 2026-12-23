/** Standalone worker process for production: `npm run worker` (set RUN_WORKER=false on the API). */
import { connectMongo, disconnectMongo } from "./db/mongo.js"
import { startCourseWorker, stopWorker } from "./jobs/worker.js"
import { logger } from "./utils/logger.js"

await connectMongo()
const worker = startCourseWorker()
logger.info("Course worker started")

let stopping = false
const shutdown = async (signal: string) => {
  if (stopping) return
  stopping = true
  logger.info({ signal }, "Stopping course worker")
  await stopWorker(worker)
  await disconnectMongo()
  process.exit(0)
}
process.on("SIGINT", () => void shutdown("SIGINT"))
process.on("SIGTERM", () => void shutdown("SIGTERM"))

process.on("unhandledRejection", (reason) => logger.error({ err: reason }, "Unhandled promise rejection"))
process.on("uncaughtException", (err) => {
  logger.fatal({ err }, "Uncaught exception, exiting")
  process.exit(1)
})
