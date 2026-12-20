import bcrypt from "bcryptjs"
import jwt from "jsonwebtoken"

import { env } from "../config/env.js"
import { Admin, type AdminRole } from "../models/index.js"
import { HttpError } from "../utils/httpError.js"

const BCRYPT_ROUNDS = 12

export type TokenPayload = { sub: string; email: string; role: AdminRole }

export function hashPassword(password: string) {
  return bcrypt.hash(password, BCRYPT_ROUNDS)
}

export function signToken(payload: TokenPayload) {
  return jwt.sign(payload, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN as jwt.SignOptions["expiresIn"],
    algorithm: "HS256",
  })
}

export function verifyToken(token: string): TokenPayload {
  const decoded = jwt.verify(token, env.JWT_SECRET, { algorithms: ["HS256"] })
  if (typeof decoded === "string" || !decoded.sub || !decoded.role) {
    throw HttpError.unauthorized("Invalid token")
  }
  return decoded as TokenPayload
}

// Compared against when the email is unknown, so a wrong email and a wrong password take the same time.
const DUMMY_HASH = bcrypt.hashSync("not-a-real-password", BCRYPT_ROUNDS)

export async function login(email: string, password: string) {
  const admin = await Admin.findOne({ email }).select("+passwordHash")
  const valid = await bcrypt.compare(password, admin?.passwordHash ?? DUMMY_HASH)
  if (!admin || !valid) throw HttpError.unauthorized("Invalid email or password")

  const payload: TokenPayload = { sub: admin.id, email: admin.email, role: admin.role }
  return {
    token: signToken(payload),
    expiresIn: env.JWT_EXPIRES_IN,
    admin: { id: admin.id, email: admin.email, role: admin.role },
  }
}
