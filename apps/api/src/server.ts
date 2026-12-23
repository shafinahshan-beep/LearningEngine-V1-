import { env } from "./config/env.js"
import { createApp } from "./app.js"
import { connectMongo, disconnectMongo } from "./db/mongo.js"
import { connectRedis, disconnectRedis } from "./db/redis.js"
import { logger } from "./utils/logger.js"

async function main() {
  await connectMongo()
  await connectRedis()

  const server = createApp().listen(env.PORT, () => {
    logger.info(`Course service listening on http://localhost:${env.PORT}/api/v1`)
  })

  const shutdown = async (signal: string) => {
    logger.info({ signal }, "Shutting down")
    server.close()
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
