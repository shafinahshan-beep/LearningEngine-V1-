import request from "supertest"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { createApp } from "../src/app.js"
import { EmailToken, Student, StudentSession } from "../src/models/index.js"
import { mailer, mailSettled, type Mail } from "../src/services/mail.service.js"
import { useTestDb } from "./helpers.js"

const app = createApp()
const S = "/api/v1/student"
const SAM = { name: "Sam http://spam.test", email: "sam@test.dev", password: "long-enough-1" }
const NEW = "another-long-1"

let sent: Mail[]
beforeEach(() => {
  sent = []
  vi.spyOn(mailer, "send").mockImplementation(async (m) => void sent.push(m))
})
afterEach(() => vi.restoreAllMocks())

const post = (path: string, body: object) => request(app).post(`${S}${path}`).send(body)
const token = (m: Mail) => m.link!.url.split("#")[1]!
const to = (email: string, subject: RegExp) => sent.filter((m) => m.to === email && subject.test(m.subject))

async function signedIn(over: Partial<typeof SAM> = {}) {
  const agent = request.agent(app)
  await agent.post(`${S}/signup`).send({ ...SAM, ...over }).expect(201)
  return agent
}
async function resetToken() {
  await post("/password/forgot", { email: SAM.email }).expect(200)
  await mailSettled()
  return token(to(SAM.email, /Reset/).at(-1)!)
}

describe("password reset", () => {
  useTestDb()

  it("lets the owner of the mailbox choose a new password, and signs out every other browser", async () => {
    const old = await signedIn()
    const link = await resetToken()
    const here = request.agent(app)
    const res = await here.post(`${S}/password/reset`).send({ token: link, password: NEW }).expect(200)
    expect(res.body.data).toMatchObject({ email: SAM.email, unconfirmed: false })
    expect((await here.get(`${S}/me`)).body.data.email).toBe(SAM.email)
    expect((await old.get(`${S}/me`)).body.data).toBeNull()
    await post("/signin", SAM).expect(401)
    await post("/signin", { ...SAM, password: NEW }).expect(200)
    expect(to(SAM.email, /was changed/)).toHaveLength(1)
  })

  it("answers the same whether or not there is an account, and only mails accounts", async () => {
    await signedIn()
    const known = await post("/password/forgot", { email: "SAM@test.dev" }).expect(200)
    const unknown = await post("/password/forgot", { email: "who@test.dev" }).expect(200)
    expect(unknown.body).toEqual(known.body)
    await mailSettled()
    expect(to("who@test.dev", /./)).toHaveLength(0)
    expect(to(SAM.email, /Reset/)).toHaveLength(1)
  })

  it("uses a link once, even when two requests arrive together, and drops the other links", async () => {
    await signedIn()
    const [first, second] = [await resetToken(), await resetToken()]
    const both = await Promise.all([1, 2].map(() => post("/password/reset", { token: first, password: NEW })))
    expect(both.map((r) => r.status).sort()).toEqual([200, 400])
    expect((await post("/password/reset", { token: second, password: NEW }).expect(400)).body.error.code).toBe("LINK_INVALID")
  })

  it("rejects expired, made-up and wrong-purpose links", async () => {
    await signedIn()
    const confirm = token(to(SAM.email, /Confirm/)[0]!)
    await post("/password/reset", { token: confirm, password: NEW }).expect(400)
    await post("/password/reset", { token: "x".repeat(43), password: NEW }).expect(400)
    await post("/password/reset", { token: { $ne: "" }, password: NEW }).expect(400)
    const link = await resetToken()
    await EmailToken.updateMany({ purpose: "reset" }, { expiresAt: new Date(Date.now() - 1000) })
    await post("/password/reset", { token: link, password: NEW }).expect(400)
    await post("/signin", SAM).expect(200)
  })

  it("keeps the link when the new password is too short", async () => {
    await signedIn()
    const link = await resetToken()
    expect((await post("/password/reset", { token: link, password: "short" }).expect(400)).body.error.details[0].path).toBe("password")
    await post("/password/reset", { token: link, password: NEW }).expect(200)
  })

  it("stops working after the password was changed the normal way", async () => {
    const agent = await signedIn()
    const link = await resetToken()
    await agent.post(`${S}/password`).send({ currentPassword: SAM.password, newPassword: NEW }).expect(200)
    await post("/password/reset", { token: link, password: "third-long-1" }).expect(400)
  })

  it("sends at most three an hour, without saying so", async () => {
    await signedIn()
    for (let i = 0; i < 5; i++) {
      await post("/password/forgot", { email: SAM.email }).expect(200)
      await mailSettled()
    }
    expect(to(SAM.email, /Reset/)).toHaveLength(3)
  })

  it("stores no usable link, ignores forged hosts, and never repeats the name someone typed", async () => {
    await signedIn()
    await post("/password/forgot", { email: SAM.email }).set("Host", "evil.test").set("X-Forwarded-Host", "evil.test").expect(200)
    await mailSettled()
    expect(sent).toHaveLength(2)
    const stored = JSON.stringify(await EmailToken.find().lean())
    for (const m of sent) {
      expect(m.link!.url).toMatch(/^http:\/\/localhost:5174\//)
      expect(stored).not.toContain(token(m))
      expect(JSON.stringify(m)).not.toContain("spam")
    }
  })

  it("still answers when the mail server is down", async () => {
    vi.mocked(mailer.send).mockRejectedValue(new Error("no connection"))
    await signedIn()
    await post("/password/forgot", { email: SAM.email }).expect(200)
    await mailSettled()
  })
})

describe("email address", () => {
  useTestDb()

  it("is confirmed by the link from the sign-up email", async () => {
    const agent = await signedIn()
    expect((await agent.get(`${S}/me`)).body.data.unconfirmed).toBe(true)
    const link = token(to(SAM.email, /Confirm/)[0]!)
    expect((await post("/email/confirm", { token: link }).expect(200)).body.data).toEqual({ email: SAM.email })
    expect((await agent.get(`${S}/me`)).body.data.unconfirmed).toBe(false)
    await post("/email/confirm", { token: link }).expect(400)
  })

  it("changes only once the new address is confirmed, and warns the old one at once", async () => {
    const agent = await signedIn()
    await agent.post(`${S}/email`).send({ email: "new@test.dev", password: "nope" }).expect(403)
    await agent.post(`${S}/email`).send({ email: "New@test.dev", password: SAM.password }).expect(200)
    expect((await agent.get(`${S}/me`)).body.data.email).toBe(SAM.email)
    expect(to(SAM.email, /being changed/)).toHaveLength(1)

    const oldReset = await resetToken()
    await post("/email/confirm", { token: token(to("new@test.dev", /Confirm/)[0]!) }).expect(200)
    expect((await agent.get(`${S}/me`)).body.data).toMatchObject({ email: "new@test.dev", unconfirmed: false })
    await post("/password/reset", { token: oldReset, password: NEW }).expect(400)
    await post("/signin", SAM).expect(401)
    await post("/signin", { ...SAM, email: "new@test.dev" }).expect(200)
  })

  it("a password reset from the old address cancels a change", async () => {
    const agent = await signedIn()
    await agent.post(`${S}/email`).send({ email: "thief@test.dev", password: SAM.password }).expect(200)
    await post("/password/reset", { token: await resetToken(), password: NEW }).expect(200)
    await post("/email/confirm", { token: token(to("thief@test.dev", /Confirm/)[0]!) }).expect(400)
    expect((await Student.findOne())!.email).toBe(SAM.email)
  })

  it("can't become an address that has an account, also when that account came later", async () => {
    await signedIn({ email: "kim@test.dev" })
    const agent = await signedIn()
    const taken = await agent.post(`${S}/email`).send({ email: "kim@test.dev", password: SAM.password }).expect(409)
    expect(taken.body.error.details[0].path).toBe("email")
    await agent.post(`${S}/email`).send({ email: "late@test.dev", password: SAM.password }).expect(200)
    const link = token(to("late@test.dev", /Confirm/)[0]!)
    await signedIn({ email: "late@test.dev" })
    await post("/email/confirm", { token: link }).expect(409)
  })

  it("says so when there were too many links, and needs a session", async () => {
    const agent = await signedIn()
    for (let i = 0; i < 2; i++) await agent.post(`${S}/email/resend`).expect(200)
    await agent.post(`${S}/email/resend`).expect(409)
    await post("/email/resend", {}).expect(401)
    await post("/email", { email: "a@test.dev", password: "x" }).expect(401)
  })

  it("links are deleted with the account", async () => {
    const agent = await signedIn()
    await agent.delete(`${S}/account`).send({ password: SAM.password }).expect(200)
    expect([await EmailToken.countDocuments(), await StudentSession.countDocuments()]).toEqual([0, 0])
  })
})

describe("without a mail server in production", () => {
  useTestDb()
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it("is off, and says so", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.resetModules()
    const { mailEnabled } = await import("../src/services/mail.service.js")
    expect(mailEnabled()).toBe(false)
    vi.stubEnv("SMTP_HOST", "smtp.test")
    vi.resetModules()
    await expect(import("../src/config/env.js")).rejects.toThrow("MAIL_FROM")
  })
})
