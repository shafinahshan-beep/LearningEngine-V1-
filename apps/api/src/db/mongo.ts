import mongoose from "mongoose"

import { env } from "../config/env.js"
import { logger } from "../utils/logger.js"

mongoose.set("strictQuery", true)

export async function connectMongo(uri: string = env.MONGODB_URI) {
  if (mongoose.connection.readyState === 1) return mongoose.connection
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 })
  logger.info({ db: mongoose.connection.name }, "MongoDB connected")
  return mongoose.connection
}

export async function disconnectMongo() {
  await mongoose.disconnect()
}

export function mongoStatus(): "up" | "down" {
  return mongoose.connection.readyState === 1 ? "up" : "down"
}
