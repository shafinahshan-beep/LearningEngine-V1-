import mongoose from "mongoose"
import { afterAll, beforeAll, beforeEach } from "vitest"

import { connectMongo, disconnectMongo } from "../src/db/mongo.js"
import { Admin } from "../src/models/index.js"
import { hashPassword } from "../src/services/auth.service.js"

/** Connects to the test database once per file and empties it before each test. */
export function useTestDb() {
  beforeAll(async () => {
    await connectMongo()
    await mongoose.connection.syncIndexes()
  })
  beforeEach(async () => {
    const collections = await mongoose.connection.db!.collections()
    await Promise.all(collections.map((c) => c.deleteMany({})))
  })
  afterAll(async () => {
    await disconnectMongo()
  })
}

export const ADMIN = { email: "admin@test.dev", password: "correct-horse-battery" }

export async function createAdmin() {
  return Admin.create({ email: ADMIN.email, passwordHash: await hashPassword(ADMIN.password), role: "admin" })
}
