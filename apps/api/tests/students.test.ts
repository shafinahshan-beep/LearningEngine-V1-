import { Types } from "mongoose"
import request from "supertest"
import { afterAll, beforeEach, describe, expect, it } from "vitest"

import { createApp } from "../src/app.js"
import { closeQueue, courseQueue } from "../src/jobs/queue.js"
import { Course, Lesson, Progress, Student, StudentSession } from "../src/models/index.js"
import { deleteCourse } from "../src/services/course.service.js"
import { startGeneration } from "../src/services/generation.service.js"
import { ADMIN, createAdmin, useTestDb } from "./helpers.js"

const app = createApp()
const S = "/api/v1/student"
const SAM = { name: "Sam", email: "sam@test.dev", password: "long-enough-1" }

/** A browser: keeps the session cookie between requests. */
async function signedIn(over: Partial<typeof SAM> = {}) {
  const agent = request.agent(app)
  await agent.post(`${S}/signup`).send({ ...SAM, ...over }).expect(201)
  return agent
}

async function seedCourse(status: "published" | "draft" = "published", youtubeId = "vidA0000001") {
  const course = await Course.create({ title: "Course", slug: youtubeId.toLowerCase(), status, lessonCount: 2, source: { type: "video", url: `https://youtu.be/${youtubeId}`, youtubeId }, generation: { state: "completed" } })
  const lessons = await Lesson.insertMany([1, 2].map((n) => ({ courseId: course._id, position: n, videoId: youtubeId, startSeconds: n * 100, endSeconds: n * 100 + 50, title: `L${n}` })))
  return { id: course.id as string, a: lessons[0]!.id as string, b: lessons[1]!.id as string }
}

describe("student accounts", () => {
  useTestDb()

  it("signs up, stays signed in with a protected cookie, and never returns the password hash", async () => {
    const agent = request.agent(app)
    const res = await agent.post(`${S}/signup`).send({ ...SAM, email: "Sam@Test.dev" }).expect(201)
    expect(res.body.data).toEqual({ id: expect.any(String), name: "Sam", email: "sam@test.dev", unconfirmed: true })
    const cookie = res.headers["set-cookie"]![0]!
    expect(cookie).toMatch(/HttpOnly/)
    expect(cookie).toMatch(/SameSite=Lax/)
    expect(cookie).toMatch(/Path=\/api\/v1\/student/)
    expect(res.headers["cache-control"]).toBe("no-store")
    expect((await agent.get(`${S}/me`).expect(200)).body.data.email).toBe("sam@test.dev")

    // The database holds neither the password nor a usable token.
    const token = cookie.match(/=([^;]+)/)![1]!
    expect(JSON.stringify(await StudentSession.find().lean())).not.toContain(token)
    expect((await Student.findOne().select("+passwordHash"))!.passwordHash).toMatch(/^\$2/)
  })

  it("answers /me with null when signed out, and 401 for progress", async () => {
    expect((await request(app).get(`${S}/me`).expect(200)).body.data).toBeNull()
    await request(app).get(`${S}/progress`).expect(401)
  })

  it("refuses a second account for the same email, even when both arrive at once", async () => {
    const both = await Promise.all([1, 2].map(() => request(app).post(`${S}/signup`).send(SAM)))
    expect(both.map((r) => r.status).sort()).toEqual([201, 409])
    const again = await request(app).post(`${S}/signup`).send({ ...SAM, email: "SAM@test.dev" }).expect(409)
    expect(again.body.error.message).toMatch(/already an account/)
    expect(await Student.countDocuments()).toBe(1)
  })

  it("checks names, emails and password length, counting bytes", async () => {
    const bad = async (over: object) => (await request(app).post(`${S}/signup`).send({ ...SAM, ...over }).expect(400)).body.error.details[0].path
    expect(await bad({ name: "  " })).toBe("name")
    expect(await bad({ email: "nope" })).toBe("email")
    expect(await bad({ password: "short" })).toBe("password")
    expect(await bad({ password: "é".repeat(37) })).toBe("password")
  })

  it("signs in with the right password only, with one message for unknown and wrong", async () => {
    await signedIn()
    await request(app).post(`${S}/signin`).send({ email: "SAM@test.dev", password: SAM.password }).expect(200)
    const wrong = await request(app).post(`${S}/signin`).send({ email: SAM.email, password: "x" }).expect(401)
    const unknown = await request(app).post(`${S}/signin`).send({ email: "who@test.dev", password: "x" }).expect(401)
    expect(unknown.body).toEqual(wrong.body)
    expect(wrong.headers["set-cookie"]).toBeUndefined()
  })

  it("ends the session on the server when signing out", async () => {
    const res = await request(app).post(`${S}/signup`).send(SAM)
    const cookie = res.headers["set-cookie"]![0]!.split(";")[0]!
    await request(app).post(`${S}/signout`).set("Cookie", cookie).expect(200)
    expect((await request(app).get(`${S}/me`).set("Cookie", cookie)).body.data).toBeNull()
  })

  it("rejects an expired session even before MongoDB removes it", async () => {
    const agent = await signedIn()
    await StudentSession.updateMany({}, { expiresAt: new Date(Date.now() - 1000) })
    expect((await agent.get(`${S}/me`)).body.data).toBeNull()
  })

  it("changing the password needs the current one and signs out other browsers", async () => {
    const here = await signedIn()
    const elsewhere = request.agent(app)
    await elsewhere.post(`${S}/signin`).send(SAM).expect(200)

    const wrong = await here.post(`${S}/password`).send({ currentPassword: "nope", newPassword: "another-long-1" }).expect(403)
    expect(wrong.body.error.code).toBe("WRONG_PASSWORD")
    await here.post(`${S}/password`).send({ currentPassword: SAM.password, newPassword: "another-long-1" }).expect(200)

    expect((await here.get(`${S}/me`)).body.data).not.toBeNull()
    expect((await elsewhere.get(`${S}/me`)).body.data).toBeNull()
    await request(app).post(`${S}/signin`).send(SAM).expect(401)
    await request(app).post(`${S}/signin`).send({ ...SAM, password: "another-long-1" }).expect(200)
  })

  it("deleting the account removes everything about that student only", async () => {
    const course = await seedCourse()
    const sam = await signedIn()
    const kim = await signedIn({ email: "kim@test.dev" })
    for (const who of [sam, kim]) await who.patch(`${S}/progress/${course.id}`).send({ lessonId: course.a, done: true }).expect(200)

    await sam.delete(`${S}/account`).send({ password: "nope" }).expect(403)
    await sam.delete(`${S}/account`).send({ password: SAM.password }).expect(200)
    expect((await sam.get(`${S}/me`)).body.data).toBeNull()
    expect([await Student.countDocuments(), await StudentSession.countDocuments(), await Progress.countDocuments()]).toEqual([1, 1, 1])
  })
})

describe("students and admins are separate", () => {
  useTestDb()

  it("a student session opens no admin route, and an admin token opens no student route", async () => {
    const res = await request(app).post(`${S}/signup`).send(SAM)
    const session = res.headers["set-cookie"]![0]!.split(";")[0]!
    const token = session.split("=")[1]!
    for (const path of ["/api/v1/admin/courses", "/api/v1/admin/stats", "/api/v1/auth/me"]) {
      await request(app).get(path).set("Cookie", session).expect(401)
      await request(app).get(path).set("Authorization", `Bearer ${token}`).expect(401)
    }
    await createAdmin()
    await request(app).post("/api/v1/auth/login").send(SAM).expect(401)
    await request(app).post(`${S}/signin`).send(ADMIN).expect(401)
    const admin = (await request(app).post("/api/v1/auth/login").send(ADMIN)).body.data.token
    await request(app).get(`${S}/progress`).set("Authorization", `Bearer ${admin}`).set("Cookie", `learning-session=${admin}`).expect(401)
  })

  it("refuses changes sent from other sites", async () => {
    const agent = await signedIn()
    for (const site of ["cross-site", "same-site"]) await agent.post(`${S}/signout`).set("Sec-Fetch-Site", site).expect(403)
    expect((await agent.get(`${S}/me`)).body.data).not.toBeNull()
    await agent.post(`${S}/signout`).set("Sec-Fetch-Site", "same-origin").expect(200)
  })
})

describe("progress", () => {
  useTestDb()
  let course: Awaited<ReturnType<typeof seedCourse>>
  beforeEach(async () => {
    course = await seedCourse()
  })
  afterAll(closeQueue)

  it("records opened, finished and un-finished lessons, once each", async () => {
    const agent = await signedIn()
    const url = `${S}/progress/${course.id}`
    await agent.patch(url).send({ lessonId: course.a }).expect(200)
    await agent.patch(url).send({ lessonId: course.a, done: true }).expect(200)
    await agent.patch(url).send({ lessonId: course.a, done: true }).expect(200)
    await agent.patch(url).send({ lessonId: course.b }).expect(200)
    const get = async () => (await agent.get(`${S}/progress`)).body.data[course.id]
    expect(await get()).toEqual({ done: [course.a], last: course.b, at: expect.any(Number) })
    await agent.patch(url).send({ lessonId: course.a, done: false }).expect(200)
    expect((await get()).done).toEqual([])
  })

  it("reads back whatever a new student does first", async () => {
    const opened = await signedIn()
    await opened.patch(`${S}/progress/${course.id}`).send({ lessonId: course.a }).expect(200)
    expect((await opened.get(`${S}/progress`).expect(200)).body.data[course.id]).toEqual({ done: [], last: course.a, at: expect.any(Number) })

    const unfinished = await signedIn({ email: "kim@test.dev" })
    await unfinished.patch(`${S}/progress/${course.id}`).send({ lessonId: course.a, done: false }).expect(200)
    expect((await unfinished.get(`${S}/progress`).expect(200)).body.data).toEqual({})
  })

  it("keeps merged progress in a course that is unpublished for now", async () => {
    const agent = await signedIn()
    await Course.updateOne({ _id: course.id }, { status: "unpublished" })
    const merged = (await agent.post(`${S}/progress/merge`).send({ [course.id]: { done: [course.a], last: course.a, at: 5 } }).expect(200)).body.data
    expect(merged[course.id].done).toEqual([course.a])
  })

  it("survives several first writes at once", async () => {
    const agent = await signedIn()
    const writes = await Promise.all([course.a, course.b, course.a, course.b].map((lessonId) => agent.patch(`${S}/progress/${course.id}`).send({ lessonId, done: true })))
    expect(writes.every((r) => r.status === 200)).toBe(true)
    expect((await agent.get(`${S}/progress`)).body.data[course.id].done.sort()).toEqual([course.a, course.b].sort())
  })

  it("keeps students apart", async () => {
    const sam = await signedIn()
    const kim = await signedIn({ email: "kim@test.dev" })
    await sam.patch(`${S}/progress/${course.id}`).send({ lessonId: course.a, done: true }).expect(200)
    expect((await kim.get(`${S}/progress`)).body.data).toEqual({})
  })

  it("accepts only lessons of that course, and only published courses", async () => {
    const agent = await signedIn()
    const draft = await seedCourse("draft", "vidB0000001")
    await agent.patch(`${S}/progress/${course.id}`).send({ lessonId: draft.a, done: true }).expect(404)
    await agent.patch(`${S}/progress/${draft.id}`).send({ lessonId: draft.a, done: true }).expect(404)
    await agent.patch(`${S}/progress/nope`).send({ lessonId: course.a }).expect(400)
    expect(await Progress.countDocuments()).toBe(0)
  })

  it("merges a browser's progress, ignoring unknown ids, and repeating it changes nothing", async () => {
    const agent = await signedIn()
    await agent.patch(`${S}/progress/${course.id}`).send({ lessonId: course.a, done: true })
    await agent.patch(`${S}/progress/${course.id}`).send({ lessonId: course.a })
    const gone = new Types.ObjectId().toHexString()
    const browser = { [course.id]: { done: [course.b, gone], last: course.b, at: 1000 }, [gone]: { done: [gone], last: gone, at: 5 } }
    const first = (await agent.post(`${S}/progress/merge`).send(browser).expect(200)).body.data
    expect(Object.keys(first)).toEqual([course.id])
    expect(first[course.id].done.sort()).toEqual([course.a, course.b].sort())
    expect(first[course.id].last).toBe(course.a) // The account was used more recently.
    expect((await agent.post(`${S}/progress/merge`).send(browser)).body.data).toEqual(first)
  })

  it("continues where the browser was if that is newer, without trusting a clock in the future", async () => {
    const agent = await signedIn()
    const future = Date.now() + 1e10
    const merged = (await agent.post(`${S}/progress/merge`).send({ [course.id]: { done: [], last: course.b, at: future } }).expect(200)).body.data
    expect(merged[course.id].last).toBe(course.b)
    expect(merged[course.id].at).toBeLessThanOrEqual(Date.now())
  })

  it("rejects malformed progress", async () => {
    const agent = await signedIn()
    for (const body of [{ nope: { done: [], last: null, at: 1 } }, { [course.id]: { done: "x", last: null, at: 1 } }, { [course.id]: { done: [{ $gt: "" }], last: null, at: 1 } }]) {
      await agent.post(`${S}/progress/merge`).send(body).expect(400)
    }
  })

  it("is cleared when the course is deleted or regenerated", async () => {
    const agent = await signedIn()
    const other = await seedCourse("published", "vidB0000001")
    for (const c of [course, other]) await agent.patch(`${S}/progress/${c.id}`).send({ lessonId: c.a, done: true }).expect(200)

    await deleteCourse(course.id)
    expect(Object.keys((await agent.get(`${S}/progress`)).body.data)).toEqual([other.id])
    await Course.updateOne({ _id: other.id }, { status: "unpublished" })
    await startGeneration({ url: "https://youtu.be/vidB0000001", regenerate: true })
    expect(await Progress.countDocuments()).toBe(0)
    await courseQueue().obliterate({ force: true })
  })
})
