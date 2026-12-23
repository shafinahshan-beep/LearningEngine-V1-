import cors from "cors"
import express from "express"
import helmet from "helmet"
import { pinoHttp } from "pino-http"

import { env } from "./config/env.js"
import { errorHandler, notFound } from "./middleware/errorHandler.js"
import { apiRouter } from "./routes/index.js"
import { logger } from "./utils/logger.js"

/** Builds the Express app without starting a server or connecting to databases (tests use this directly). */
export function createApp() {
  const app = express()

  app.disable("x-powered-by")
  app.set("trust proxy", 1)
  app.use(helmet())
  app.use(
    cors({
      origin: (origin, cb) => cb(null, !origin || env.CORS_ORIGINS.includes(origin)),
      credentials: false,
    })
  )
  app.use(express.json({ limit: "1mb" }))
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === "/api/v1/health" } }))

  app.use("/api/v1", apiRouter)

  app.use(notFound)
  app.use(errorHandler)
  return app
}
