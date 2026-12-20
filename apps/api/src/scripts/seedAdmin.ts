/**
 * Creates the first admin from SEED_ADMIN_EMAIL / SEED_ADMIN_PASSWORD.
 * Safe to run twice: an existing admin is left alone unless --reset-password is passed.
 */
import { z } from "zod"

import { connectMongo, disconnectMongo } from "../db/mongo.js"
import { Admin } from "../models/index.js"
import { hashPassword } from "../services/auth.service.js"

const input = z
  .object({
    SEED_ADMIN_EMAIL: z.email(),
    SEED_ADMIN_PASSWORD: z.string().min(12, "SEED_ADMIN_PASSWORD must be at least 12 characters"),
  })
  .safeParse(process.env)

async function main() {
  if (!input.success) {
    console.error(input.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n"))
    process.exit(1)
  }
  const email = input.data.SEED_ADMIN_EMAIL.toLowerCase()
  const reset = process.argv.includes("--reset-password")

  await connectMongo()
  const existing = await Admin.findOne({ email })
  if (existing && !reset) {
    console.log(`Admin ${email} already exists (pass --reset-password to change the password).`)
  } else if (existing) {
    existing.passwordHash = await hashPassword(input.data.SEED_ADMIN_PASSWORD)
    await existing.save()
    console.log(`Password reset for ${email}.`)
  } else {
    await Admin.create({ email, passwordHash: await hashPassword(input.data.SEED_ADMIN_PASSWORD), role: "admin" })
    console.log(`Created admin ${email}.`)
  }
  await disconnectMongo()
}

main().catch(async (err) => {
  console.error(err)
  await disconnectMongo().catch(() => {})
  process.exit(1)
})
