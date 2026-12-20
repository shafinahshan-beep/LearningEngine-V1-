import request from "supertest"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { createApp } from "../src/app.js"
import { connectMongo, disconnectMongo } from "../src/db/mongo.js"
import { connectRedis, disconnectRedis } from "../src/db/redis.js"

describe("GET /api/v1/health", () => {
  beforeAll(async () => {
    await connectMongo()
    await connectRedis()
  })
  afterAll(async () => {
    await disconnectRedis()
    await disconnectMongo()
  })

  it("reports MongoDB and Redis as up", async () => {
    const res = await request(createApp()).get("/api/v1/health")
    expect(res.status).toBe(200)
    expect(res.body.data).toMatchObject({ status: "ok", services: { mongo: "up", redis: "up" } })
  })
})
