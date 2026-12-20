import { Redis } from "ioredis"

import { env } from "../config/env.js"
import { logger } from "../utils/logger.js"

let client: Redis | null = null

/**
 * Shared Redis connection. BullMQ (Phase 4) needs `maxRetriesPerRequest: null`, so it is set here
 * once for every user of this connection.
 */
export function getRedis(): Redis {
  if (!client) {
    client = new Redis(env.REDIS_URL, {
      maxRetriesPerRequest: null,
      lazyConnect: true,
    })
    client.on("error", (err) => logger.warn({ err: err.message }, "Redis error"))
  }
  return client
}

export async function connectRedis() {
  const redis = getRedis()
  if (redis.status === "wait") await redis.connect()
  await redis.ping()
  logger.info("Redis connected")
  return redis
}

export async function disconnectRedis() {
  if (client) {
    await client.quit().catch(() => client?.disconnect())
    client = null
  }
}

export async function redisStatus(): Promise<"up" | "down"> {
  if (!client || client.status !== "ready") return "down"
  try {
    await client.ping()
    return "up"
  } catch {
    return "down"
  }
}
