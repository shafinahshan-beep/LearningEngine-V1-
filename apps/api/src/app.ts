import cors from "cors"
import express from "express"
import helmet from "helmet"
import { pinoHttp } from "pino-http"

import { env } from "./config/env.js"
import { errorHandler, notFound } from "./middleware/errorHandler.js"
import { apiRouter } from "./routes/index.js"
import { logger } from "./utils/logger.js"

const LARGE_BODY_ROUTE = /^\/api\/v1\/admin\/videos\/[^/]+\/transcript\/?$/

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
  // Larger bodies are allowed only on routes that opt in (manual transcript upload).
  app.use("/api/v1/admin/videos", (req, _res, next) => next())
  // Routes that accept large bodies parse them themselves, after authentication.
  const jsonDefault = express.json({ limit: "1mb" })
  app.use((req, res, next) => (LARGE_BODY_ROUTE.test(req.path) ? next() : jsonDefault(req, res, next)))
  app.use(pinoHttp({ logger, autoLogging: { ignore: (req) => req.url === "/api/v1/health" } }))

  app.use("/api/v1", apiRouter)

  app.use(notFound)
  app.use(errorHandler)
  return app
}
