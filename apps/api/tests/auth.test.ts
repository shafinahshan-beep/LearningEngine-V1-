import jwt from "jsonwebtoken"
import request from "supertest"
import { describe, expect, it } from "vitest"

import { createApp } from "../src/app.js"
import { ADMIN, createAdmin, useTestDb } from "./helpers.js"

const app = createApp()

describe("POST /api/v1/auth/login", () => {
  useTestDb()

  it("returns a JWT for valid credentials", async () => {
    await createAdmin()
    const res = await request(app).post("/api/v1/auth/login").send(ADMIN)

    expect(res.status).toBe(200)
    expect(res.body.success).toBe(true)
    expect(res.body.data.admin).toMatchObject({ email: ADMIN.email, role: "admin" })
    expect(res.body.data.admin.passwordHash).toBeUndefined()
    const decoded = jwt.decode(res.body.data.token) as jwt.JwtPayload
    expect(decoded.role).toBe("admin")
  })

  it("accepts the email in any case", async () => {
    await createAdmin()
    const res = await request(app)
      .post("/api/v1/auth/login")
      .send({ ...ADMIN, email: ADMIN.email.toUpperCase() })
    expect(res.status).toBe(200)
  })

  it("rejects a wrong password with 401", async () => {
    await createAdmin()
    const res = await request(app).post("/api/v1/auth/login").send({ ...ADMIN, password: "nope" })
    expect(res.status).toBe(401)
    expect(res.body).toEqual({
      success: false,
      error: { code: "UNAUTHORIZED", message: "Invalid email or password" },
    })
  })

  it("gives an unknown email the same 401 as a wrong password", async () => {
    const res = await request(app).post("/api/v1/auth/login").send({ email: "who@test.dev", password: "x" })
    expect(res.status).toBe(401)
    expect(res.body.error.message).toBe("Invalid email or password")
  })

  it("rejects an invalid body with 400 and field details", async () => {
    const res = await request(app).post("/api/v1/auth/login").send({ email: "not-an-email" })
    expect(res.status).toBe(400)
    expect(res.body.error.code).toBe("VALIDATION_ERROR")
    const paths = res.body.error.details.map((d: { path: string }) => d.path)
    expect(paths).toEqual(expect.arrayContaining(["email", "password"]))
  })

  it("rejects malformed JSON with 400", async () => {
    const res = await request(app)
      .post("/api/v1/auth/login")
      .set("Content-Type", "application/json")
      .send("{bad json")
    expect(res.status).toBe(400)
    expect(res.body.error.message).toBe("Malformed JSON body")
  })
})

describe("protected routes", () => {
  useTestDb()

  async function token() {
    await createAdmin()
    const res = await request(app).post("/api/v1/auth/login").send(ADMIN)
    return res.body.data.token as string
  }

  it("GET /auth/me returns the admin for a valid token", async () => {
    const res = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${await token()}`)
    expect(res.status).toBe(200)
    expect(res.body.data.email).toBe(ADMIN.email)
  })

  it("rejects a missing token with 401", async () => {
    const res = await request(app).get("/api/v1/admin/anything")
    expect(res.status).toBe(401)
  })

  it("rejects a token signed with another secret", async () => {
    const forged = jwt.sign({ sub: "x", email: "x@y.z", role: "admin" }, "some-other-secret-0123456789-abcdef")
    const res = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${forged}`)
    expect(res.status).toBe(401)
  })

  it("rejects an expired token", async () => {
    const expired = jwt.sign(
      { sub: "x", email: "x@y.z", role: "admin", exp: Math.floor(Date.now() / 1000) - 60 },
      process.env.JWT_SECRET!
    )
    const res = await request(app).get("/api/v1/auth/me").set("Authorization", `Bearer ${expired}`)
    expect(res.status).toBe(401)
  })

  it("rejects a valid token without the admin role with 403", async () => {
    const viewer = jwt.sign({ sub: "x", email: "x@y.z", role: "viewer" }, process.env.JWT_SECRET!)
    const res = await request(app).get("/api/v1/admin/anything").set("Authorization", `Bearer ${viewer}`)
    expect(res.status).toBe(403)
  })
})

describe("unknown routes", () => {
  it("return the standard 404 envelope", async () => {
    const res = await request(app).get("/api/v1/does-not-exist")
    expect(res.status).toBe(404)
    expect(res.body).toMatchObject({ success: false, error: { code: "NOT_FOUND" } })
  })
})
