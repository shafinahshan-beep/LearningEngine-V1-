import request from "supertest"
import { afterAll, describe, expect, it } from "vitest"

import { createApp } from "../src/app.js"
import { closeQueue } from "../src/jobs/queue.js"
import { Certificate, Course, Lesson, Progress } from "../src/models/index.js"
import { deleteCourse } from "../src/services/course.service.js"
import { clearCourseProgress } from "../src/services/progress.service.js"
import { useTestDb } from "./helpers.js"

const app = createApp()
const S = "/api/v1/student"
const PASSWORD = "long-enough-1"

async function signedIn(email = "sam@test.dev") {
  const agent = request.agent(app)
  const id = (await agent.post(`${S}/signup`).send({ name: "sam", email, password: PASSWORD }).expect(201)).body.data.id as string
  return { agent, id }
}

async function seedCourse(status: "published" | "unpublished" = "published", lessonCount = 2) {
  const youtubeId = "vidA0000001"
  const course = await Course.create({ title: "Express", slug: "express", status, lessonCount, source: { type: "video", url: `https://youtu.be/${youtubeId}`, youtubeId }, generation: { state: "completed" } })
  const lessons = await Lesson.insertMany(Array.from({ length: lessonCount }, (_, i) => ({ courseId: course._id, position: i + 1, videoId: youtubeId, startSeconds: i * 100, endSeconds: i * 100 + 60 + i, title: `L${i}` })))
  return { id: course.id as string, lessons: lessons.map((l) => l.id as string) }
}

type Agent = Awaited<ReturnType<typeof signedIn>>["agent"]
const finish = async (agent: Agent, course: { id: string; lessons: string[] }) => {
  for (const lessonId of course.lessons) await agent.patch(`${S}/progress/${course.id}`).send({ lessonId, done: true }).expect(200)
}
const claim = (agent: Agent, courseId: string, name = "Sam Smith") => agent.post(`${S}/certificates/${courseId}`).send({ name })
const open = (code: string) => request(app).get(`/api/v1/certificates/${code}`)

describe("certificates", () => {
  useTestDb()
  afterAll(closeQueue)

  it("is issued for a finished course and can be opened by anyone with the link", async () => {
    const course = await seedCourse()
    const { agent, id } = await signedIn()
    await finish(agent, course)
    const issued = (await claim(agent, course.id, "  Sam Smith ").expect(200)).body.data
    expect(issued).toMatchObject({ name: "Sam Smith", courseTitle: "Express", lessonSeconds: [60, 61], code: expect.stringMatching(/^[a-f0-9]{24}$/) })

    const res = await open(issued.code).expect(200)
    expect(res.body.data).toEqual({ ...issued, courseSlug: "express" })
    expect(res.headers["cache-control"]).toBe("no-store")
    expect(JSON.stringify(res.body)).not.toContain("sam@test.dev")
    expect(JSON.stringify(res.body)).not.toContain(id)
    expect((await agent.get(`${S}/certificates`).expect(200)).body.data).toEqual([issued])
  })

  it("needs every current lesson to be finished", async () => {
    const course = await seedCourse()
    const { agent, id } = await signedIn()
    expect((await claim(agent, course.id).expect(409)).body.error.code).toBe("NOT_FINISHED")
    await finish(agent, { ...course, lessons: course.lessons.slice(0, 1) })
    await claim(agent, course.id).expect(409)
    // Enough finished lessons, but one is from before the course was rebuilt.
    await Progress.updateOne({ studentId: id }, { $addToSet: { done: "000000000000000000000000" } })
    await claim(agent, course.id).expect(409)
    expect(await Certificate.countDocuments()).toBe(0)
  })

  it("refuses courses that are empty or not published, blank names, and visitors who aren't signed in", async () => {
    const course = await seedCourse("published", 0)
    const { agent } = await signedIn()
    await claim(agent, course.id).expect(409)
    await Course.updateOne({ _id: course.id }, { status: "unpublished" })
    await claim(agent, course.id).expect(404)
    await claim(agent, course.id, "   ").expect(400)
    await claim(agent, course.id, "x".repeat(81)).expect(400)
    await request(app).post(`${S}/certificates/${course.id}`).send({ name: "Sam" }).expect(401)
    await request(app).get(`${S}/certificates`).expect(401)
    await open("0".repeat(24)).expect(404)
  })

  it("issues only one per course, even when asked twice at once", async () => {
    await Certificate.init()
    const course = await seedCourse()
    const { agent } = await signedIn()
    await finish(agent, course)
    const both = await Promise.all([claim(agent, course.id), claim(agent, course.id)])
    expect(both.map((r) => r.status)).toEqual([200, 200])
    const again = await claim(agent, course.id, "Someone Else").expect(200)
    expect(new Set([...both, again].map((r) => r.body.data.code)).size).toBe(1)
    expect(again.body.data.name).toBe("Sam Smith")
  })

  it("stays as issued when the course is renamed, rebuilt or deleted", async () => {
    const course = await seedCourse()
    const { agent } = await signedIn()
    await finish(agent, course)
    const { code } = (await claim(agent, course.id)).body.data
    await Course.updateOne({ _id: course.id }, { title: "New title" })
    await clearCourseProgress(course.id)
    expect((await open(code).expect(200)).body.data.courseTitle).toBe("Express")
    await deleteCourse(course.id)
    expect((await open(code).expect(200)).body.data).toMatchObject({ courseTitle: "Express", courseSlug: null })
  })

  it("is deleted with the account, and other learners' stay", async () => {
    const course = await seedCourse()
    const [sam, kim] = [await signedIn(), await signedIn("kim@test.dev")]
    const codes: string[] = []
    for (const { agent } of [sam, kim]) {
      await finish(agent, course)
      codes.push((await claim(agent, course.id)).body.data.code)
    }
    await sam.agent.delete(`${S}/account`).send({ password: PASSWORD }).expect(200)
    await open(codes[0]!).expect(404)
    await open(codes[1]!).expect(200)
  })
})
