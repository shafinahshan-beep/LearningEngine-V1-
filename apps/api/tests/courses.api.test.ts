import request from "supertest"
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest"

import { createApp } from "../src/app.js"
import { closeQueue, courseQueue } from "../src/jobs/queue.js"
import { Course, CourseModule, GenerationLog, Lesson, Video } from "../src/models/index.js"
import { ADMIN, createAdmin, useTestDb } from "./helpers.js"

const app = createApp()
const notes = {
  overview: "What this covers.",
  sections: [{ heading: "Idea", bullets: ["one"], code: null }],
  keyTerms: [{ term: "route", definition: "a path" }],
  takeaways: ["remember"],
}

/** A finished course: one 30-minute video, 3 lessons in 2 modules. */
async function seedCourse(over: { slug?: string; title?: string; status?: "draft" | "published"; category?: string; youtubeId?: string } = {}) {
  const youtubeId = over.youtubeId ?? "vidA0000001"
  await Video.updateOne({ youtubeId }, { $set: { title: "Video", durationSeconds: 1800 } }, { upsert: true })
  const course = await Course.create({
    title: over.title ?? "Express from zero",
    slug: over.slug ?? "express-from-zero",
    description: "Learn Express",
    category: over.category ?? "Backend",
    level: "beginner",
    status: over.status ?? "draft",
    publishedAt: over.status === "published" ? new Date() : null,
    source: { type: "video", url: `https://www.youtube.com/watch?v=${youtubeId}`, youtubeId },
    videoIds: [youtubeId],
    totalSeconds: 1800,
    lessonCount: 3,
    generation: { state: "completed", progress: 100 },
  })
  const [m1, m2] = await CourseModule.insertMany([
    { courseId: course._id, position: 1, title: "Basics" },
    { courseId: course._id, position: 2, title: "Going further" },
  ])
  const lessons = await Lesson.insertMany([
    { courseId: course._id, moduleId: m1!._id, position: 1, videoId: youtubeId, startSeconds: 0, endSeconds: 600, title: "Setup", notes, notesStatus: "written" },
    { courseId: course._id, moduleId: m1!._id, position: 2, videoId: youtubeId, startSeconds: 600, endSeconds: 1200, title: "Routes", notes, notesStatus: "written" },
    { courseId: course._id, moduleId: m2!._id, position: 3, videoId: youtubeId, startSeconds: 1200, endSeconds: 1800, title: "Deploy", notesStatus: "failed" },
  ])
  return { id: course.id as string, modules: [m1!.id as string, m2!.id as string], lessons: lessons.map((l) => l.id as string) }
}

describe("public course API", () => {
  useTestDb()

  it("lists only published courses, with paging, filters and cache headers", async () => {
    await seedCourse({ status: "published" })
    await seedCourse({ slug: "draft-one", title: "Secret draft", youtubeId: "vidB0000001" })
    await seedCourse({ slug: "react-basics", title: "React basics", category: "Frontend", status: "published", youtubeId: "vidC0000001" })

    const res = await request(app).get("/api/v1/courses").expect(200)
    expect(res.body.data.map((c: { slug: string }) => c.slug).sort()).toEqual(["express-from-zero", "react-basics"])
    expect(res.body.meta).toEqual({ page: 1, limit: 20, total: 2, pages: 1 })
    expect(res.headers["cache-control"]).toMatch(/max-age=60/)
    expect(res.body.data[0]).not.toHaveProperty("generation")

    const filtered = await request(app).get("/api/v1/courses?category=frontend&search=react").expect(200)
    expect(filtered.body.data.map((c: { slug: string }) => c.slug)).toEqual(["react-basics"])
    const paged = await request(app).get("/api/v1/courses?limit=1&page=2").expect(200)
    expect(paged.body.meta).toMatchObject({ page: 2, total: 2, pages: 2 })
    expect(paged.body.data).toHaveLength(1)
  })

  it("lists the categories of published courses only, merged across letter case", async () => {
    await seedCourse({ status: "published" })
    await seedCourse({ slug: "node-two", category: "backend", status: "published", youtubeId: "vidB0000001" })
    await seedCourse({ slug: "ai-one", category: "AI", status: "published", youtubeId: "vidC0000001" })
    await seedCourse({ slug: "hidden", category: "Secret", youtubeId: "vidD0000001" })

    const res = await request(app).get("/api/v1/categories").expect(200)
    expect(res.body.data).toEqual([
      { name: "AI", courseCount: 1 },
      { name: "Backend", courseCount: 2 },
    ])
    expect(res.headers["cache-control"]).toMatch(/max-age=60/)
  })

  it("treats search text literally, not as a regular expression", async () => {
    await seedCourse({ status: "published" })
    expect((await request(app).get("/api/v1/courses?search=.*").expect(200)).body.data).toHaveLength(0)
  })

  it("rejects bad query values", async () => {
    const res = await request(app).get("/api/v1/courses?limit=500&level=expert").expect(400)
    expect(res.body.error.code).toBe("VALIDATION_ERROR")
  })

  it("returns a course by slug or id with modules and lesson outlines, without notes", async () => {
    const { id } = await seedCourse({ status: "published" })
    const bySlug = await request(app).get("/api/v1/courses/express-from-zero").expect(200)
    expect((await request(app).get(`/api/v1/courses/${id}`).expect(200)).body.data.id).toBe(id)

    const course = bySlug.body.data
    expect(course.modules.map((m: { title: string }) => m.title)).toEqual(["Basics", "Going further"])
    expect(course.modules[0].lessons.map((l: { title: string }) => l.title)).toEqual(["Setup", "Routes"])
    expect(course.modules[0].lessons[0]).toMatchObject({ position: 1, durationSeconds: 600, hasNotes: true })
    expect(course.modules[1].lessons[0].hasNotes).toBe(false)
    expect(JSON.stringify(course)).not.toContain("remember")
  })

  it("hides drafts and unpublished courses", async () => {
    const { id } = await seedCourse()
    await request(app).get("/api/v1/courses/express-from-zero").expect(404)
    await request(app).get(`/api/v1/courses/${id}`).expect(404)
    await request(app).get("/api/v1/courses/express-from-zero/lessons/1").expect(404)
  })

  it("returns one lesson with notes, embed URL and neighbours", async () => {
    await seedCourse({ status: "published" })
    const first = (await request(app).get("/api/v1/courses/express-from-zero/lessons/1").expect(200)).body.data
    expect(first).toMatchObject({
      position: 1,
      title: "Setup",
      module: { title: "Basics" },
      course: { slug: "express-from-zero", lessonCount: 3 },
      embedUrl: "https://www.youtube-nocookie.com/embed/vidA0000001?start=0&end=600&rel=0",
      previousPosition: null,
      nextPosition: 2,
    })
    expect(first.notes.takeaways).toEqual(["remember"])

    const last = (await request(app).get("/api/v1/courses/express-from-zero/lessons/3").expect(200)).body.data
    expect(last).toMatchObject({ previousPosition: 2, nextPosition: null, notes: null })

    await request(app).get("/api/v1/courses/express-from-zero/lessons/4").expect(404)
    await request(app).get("/api/v1/courses/express-from-zero/lessons/0").expect(400)
  })
})

describe("admin course API", () => {
  useTestDb()
  let token = ""
  const auth = () => ({ Authorization: `Bearer ${token}` })

  beforeAll(async () => {
    await courseQueue().obliterate({ force: true })
  })
  afterAll(async () => {
    await courseQueue().obliterate({ force: true })
    await closeQueue()
  })
  beforeEach(async () => {
    await createAdmin()
    token = (await request(app).post("/api/v1/auth/login").send(ADMIN).expect(200)).body.data.token
  })

  it("requires an admin token", async () => {
    await request(app).get("/api/v1/admin/courses").expect(401)
    await request(app).post("/api/v1/admin/courses/generate").send({ url: "https://youtu.be/vidA0000001" }).expect(401)
    await request(app).get("/api/v1/admin/courses").set("Authorization", "Bearer nope").expect(401)
  })

  it("queues a build, and doesn't queue a second one for the same link", async () => {
    const first = await request(app).post("/api/v1/admin/courses/generate").set(auth()).send({ url: "https://www.youtube.com/watch?v=vidA0000001", category: "Backend" }).expect(202)
    expect(first.body.data).toMatchObject({ status: "queued", jobId: expect.stringMatching(/^course-.+-1$/) })

    const course = (await Course.findById(first.body.data.courseId))!
    expect(course).toMatchObject({ status: "draft", category: "Backend", source: { type: "video", youtubeId: "vidA0000001" } })
    expect(await courseQueue().getJob(first.body.data.jobId)).toBeTruthy()

    const again = await request(app).post("/api/v1/admin/courses/generate").set(auth()).send({ url: "https://youtu.be/vidA0000001" }).expect(200)
    expect(again.body.data).toMatchObject({ courseId: first.body.data.courseId, status: "already-building" })
    await request(app).post(`/api/v1/admin/courses/${first.body.data.courseId}/rebuild`).set(auth()).expect(409)

    const log = await request(app).get(`/api/v1/admin/courses/${first.body.data.courseId}/build-log`).set(auth()).expect(200)
    expect(log.body.data).toMatchObject({ running: true, stalled: false, generation: { state: "queued" } })
  })

  it("rejects links that aren't YouTube and invalid bodies", async () => {
    const notYouTube = await request(app).post("/api/v1/admin/courses/generate").set(auth()).send({ url: "https://vimeo.com/123" }).expect(400)
    expect(notYouTube.body.error.message).toMatch(/YouTube/)
    await request(app).post("/api/v1/admin/courses/generate").set(auth()).send({ url: "https://youtu.be/vidA0000001", level: "expert" }).expect(400)
  })

  it("lists all courses including drafts, filtered by status", async () => {
    await seedCourse({ status: "published" })
    await seedCourse({ slug: "a-draft", youtubeId: "vidB0000001" })
    const all = await request(app).get("/api/v1/admin/courses").set(auth()).expect(200)
    expect(all.body.meta.total).toBe(2)
    expect(all.body.data[0]).toHaveProperty("generation")
    const drafts = await request(app).get("/api/v1/admin/courses?status=draft").set(auth()).expect(200)
    expect(drafts.body.data.map((c: { slug: string }) => c.slug)).toEqual(["a-draft"])
  })

  it("returns everything for review, notes included", async () => {
    const { id } = await seedCourse()
    const res = await request(app).get(`/api/v1/admin/courses/${id}`).set(auth()).expect(200)
    expect(res.body.data.modules[0].lessons[0].notes.overview).toBe("What this covers.")
    expect(res.body.data.videos.map((v: { youtubeId: string }) => v.youtubeId)).toEqual(["vidA0000001"])
    await request(app).get("/api/v1/admin/courses/000000000000000000000000").set(auth()).expect(404)
    await request(app).get("/api/v1/admin/courses/not-an-id").set(auth()).expect(400)
  })

  it("edits course fields, keeping slugs unique and well-formed", async () => {
    const { id } = await seedCourse()
    await seedCourse({ slug: "taken", youtubeId: "vidB0000001" })

    const res = await request(app).patch(`/api/v1/admin/courses/${id}`).set(auth()).send({ title: "Express, properly", learningObjectives: ["Build an API"] }).expect(200)
    expect(res.body.data).toMatchObject({ title: "Express, properly", learningObjectives: ["Build an API"], generation: { titleProvided: true } })

    expect((await request(app).patch(`/api/v1/admin/courses/${id}`).set(auth()).send({ slug: "taken" }).expect(409)).body.error.message).toMatch(/slug/)
    await request(app).patch(`/api/v1/admin/courses/${id}`).set(auth()).send({ slug: "Not A Slug" }).expect(400)
    await request(app).patch(`/api/v1/admin/courses/${id}`).set(auth()).send({}).expect(400)
    // Unknown fields are dropped, so status can't be set here (publishing has its own checks).
    await request(app).patch(`/api/v1/admin/courses/${id}`).set(auth()).send({ status: "published" }).expect(400)
    await request(app).patch(`/api/v1/admin/courses/${id}`).set(auth()).send({ status: "published", description: "x" }).expect(200)
    expect((await Course.findById(id))!.status).toBe("draft")
  })

  it("edits a module", async () => {
    const { id, modules } = await seedCourse()
    const res = await request(app).patch(`/api/v1/admin/courses/${id}/modules/${modules[0]}`).set(auth()).send({ title: "First steps" }).expect(200)
    expect(res.body.data.title).toBe("First steps")
    const other = await seedCourse({ slug: "other", youtubeId: "vidB0000001" })
    await request(app).patch(`/api/v1/admin/courses/${other.id}/modules/${modules[0]}`).set(auth()).send({ title: "x" }).expect(404)
  })

  it("edits a lesson, checking its time range", async () => {
    const { id, lessons } = await seedCourse()
    const url = `/api/v1/admin/courses/${id}/lessons/${lessons[2]}`

    const ok = await request(app).patch(url).set(auth()).send({ title: "Shipping it", notes, endSeconds: 1790 }).expect(200)
    expect(ok.body.data).toMatchObject({ title: "Shipping it", endSeconds: 1790, notesStatus: "written" })

    expect((await request(app).patch(url).set(auth()).send({ startSeconds: 1100 }).expect(400)).body.error.message).toMatch(/overlaps lesson 2/)
    expect((await request(app).patch(url).set(auth()).send({ endSeconds: 1900 }).expect(400)).body.error.message).toMatch(/past the end/)
    expect((await request(app).patch(url).set(auth()).send({ startSeconds: 1795 }).expect(400)).body.error.message).toMatch(/after/)
  })

  it("publishes only finished courses with a real slug, and unpublishes", async () => {
    const { id } = await seedCourse()
    await Course.updateOne({ _id: id }, { "generation.state": "writing" })
    await request(app).patch(`/api/v1/admin/courses/${id}/publish`).set(auth()).expect(409)
    await Course.updateOne({ _id: id }, { "generation.state": "completed", slug: `draft-${id}` })
    await request(app).patch(`/api/v1/admin/courses/${id}/publish`).set(auth()).expect(409)
    await Course.updateOne({ _id: id }, { slug: "express-from-zero" })

    const published = await request(app).patch(`/api/v1/admin/courses/${id}/publish`).set(auth()).expect(200)
    expect(published.body.data).toMatchObject({ status: "published", publishedAt: expect.any(String) })
    await request(app).get("/api/v1/courses/express-from-zero").expect(200)

    await request(app).patch(`/api/v1/admin/courses/${id}/unpublish`).set(auth()).expect(200)
    await request(app).get("/api/v1/courses/express-from-zero").expect(404)
    await request(app).patch(`/api/v1/admin/courses/${id}/unpublish`).set(auth()).expect(409)
  })

  it("deletes a course and its content but keeps cached videos", async () => {
    const { id } = await seedCourse()
    await GenerationLog.create({ courseId: id, step: "metadata", label: "x", state: "done" })
    await request(app).delete(`/api/v1/admin/courses/${id}`).set(auth()).expect(200)
    expect(await Course.countDocuments()).toBe(0)
    expect(await Lesson.countDocuments()).toBe(0)
    expect(await CourseModule.countDocuments()).toBe(0)
    expect(await GenerationLog.countDocuments()).toBe(0)
    expect(await Video.countDocuments()).toBe(1)
    await request(app).delete(`/api/v1/admin/courses/${id}`).set(auth()).expect(404)
  })

  it("deletes a course whose build is still waiting in the queue", async () => {
    const { body } = await request(app).post("/api/v1/admin/courses/generate").set(auth()).send({ url: "https://youtu.be/vidD0000001" }).expect(202)
    await request(app).delete(`/api/v1/admin/courses/${body.data.courseId}`).set(auth()).expect(200)
    expect(await courseQueue().getJob(body.data.jobId)).toBeFalsy()
  })

  it("reports totals for the dashboard", async () => {
    await seedCourse({ status: "published" })
    await seedCourse({ slug: "b", youtubeId: "vidB0000001" })
    const res = await request(app).get("/api/v1/admin/stats").set(auth()).expect(200)
    expect(res.body.data).toMatchObject({ total: 2, published: 1, drafts: 1, building: 0, failed: 0 })
    expect(res.body.data.recentBuilds).toHaveLength(2)
  })
})
