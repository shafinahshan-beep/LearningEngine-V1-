import { pino } from "pino"

import { env, isProd, isTest } from "../config/env.js"

export const logger = pino({
  level: isTest ? "silent" : isProd ? "info" : "debug",
  redact: ["req.headers.authorization", "req.headers.cookie", 'res.headers["set-cookie"]', "*.password", "*.passwordHash", "*.token"],
  ...(isProd || isTest
    ? {}
    : { transport: { target: "pino-pretty", options: { colorize: true } } }),
  base: { env: env.NODE_ENV },
})
