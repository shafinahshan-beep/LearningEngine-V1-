import type { Request, Response } from "express"

import { mongoStatus } from "../db/mongo.js"
import { redisStatus } from "../db/redis.js"
import { ok } from "../utils/response.js"

export async function health(_req: Request, res: Response) {
  const services = { mongo: mongoStatus(), redis: await redisStatus() }
  const healthy = Object.values(services).every((s) => s === "up")
  ok(res, { status: healthy ? "ok" : "degraded", services, uptimeSeconds: Math.round(process.uptime()) }, healthy ? 200 : 503)
}
