import { Types } from "mongoose"
import request from "supertest"
import { afterAll, beforeEach, describe, expect, it } from "vitest"

import { createApp } from "../src/app.js"
import { closeQueue } from "../src/jobs/queue.js"
import { Course, Lesson, Progress } from "../src/models/index.js"
import { STOPPED_AFTER_DAYS, summarize } from "../src/services/insights.service.js"
import { ADMIN, createAdmin, useTestDb } from "./helpers.js"

const NOW = Date.UTC(2026, 0, 31)
const DAY = 86_400_000
const recent = new Date(NOW - DAY)
const old = new Date(NOW - 30 * DAY)
const L = ["a", "b", "c"]
const at = (s: ReturnType<typeof summarize>, key: "finished" | "active" | "stopped") => s.lessons.map((l) => l[key])

describe("summarize", () => {
  it("puts every learner in exactly one group, and the lesson counts add up", () => {
    const s = summarize(L, [
      { done: ["a", "b", "c"], last: "c", at: old },
      { done: ["a"], last: "b", at: old },
      { done: ["a"], last: "b", at: recent },
      { done: [], last: "a", at: old },
    ], NOW)
    expect(s).toMatchObject({ learners: 4, finished: 1, active: 1, stopped: 2 })
    expect(at(s, "finished")).toEqual([3, 1, 1])
    expect(at(s, "stopped")).toEqual([1, 1, 0])
    expect(at(s, "active")).toEqual([0, 1, 0])
  })

  it("places a learner where their Continue button leads", () => {
    const where = (done: string[], last: string | null) => at(summarize(L, [{ done, last, at: old }], NOW), "stopped").indexOf(1)
    expect(where(["a"], "a")).toBe(1) // last one opened is finished: the next
    expect(where(["b", "c"], "c")).toBe(0) // skipped the first: back round to it
    expect(where([], "c")).toBe(2) // jumped ahead
    expect(where(["a"], null)).toBe(1) // merged from a browser without a last lesson
  })

  it("ignores lessons that no longer exist and rows with nothing left in them", () => {
    const s = summarize(L, [
      { done: ["gone"], last: "gone", at: old },
      { done: [], last: null, at: old },
      { done: ["a", "gone", "b", "c"], last: "gone", at: old },
    ], NOW)
    expect(s).toMatchObject({ learners: 1, finished: 1, active: 0, stopped: 0 })
  })

  it("counts nobody as finished in a course without lessons", () => {
    expect(summarize([], [{ done: [], last: "x", at: old }], NOW)).toMatchObject({ learners: 0, finished: 0 })
  })

  it("calls a learner stopped only after the full waiting time", () => {
    const edge = NOW - STOPPED_AFTER_DAYS * DAY
    expect(summarize(L, [{ last: "a", at: new Date(edge) }], NOW)).toMatchObject({ active: 1, stopped: 0 })
    expect(summarize(L, [{ last: "a", at: new Date(edge - 1) }], NOW)).toMatchObject({ active: 0, stopped: 1 })
  })
})

describe("insights API", () => {
  useTestDb()
  const app = createApp()
  const api = "/api/v1"
  let auth: { Authorization: string }
  afterAll(closeQueue)
  beforeEach(async () => {
    await createAdmin()
    const res = await request(app).post(`${api}/auth/login`).send(ADMIN).expect(200)
    auth = { Authorization: `Bearer ${res.body.data.token}` }
  })

  async function seed(status: "published" | "unpublished", youtubeId: string) {
    const course = await Course.create({ title: youtubeId, slug: youtubeId.toLowerCase(), status, lessonCount: 2, source: { type: "video", url: `https://youtu.be/${youtubeId}`, youtubeId }, generation: { state: "completed" } })
    // Inserted out of order: the answer must follow the course.
    const [b, a] = await Lesson.insertMany([2, 1].map((n) => ({ courseId: course._id, position: n, videoId: youtubeId, startSeconds: n * 100, endSeconds: n * 100 + 50, title: `L${n}` })))
    return { id: course.id as string, a: a!._id, b: b!._id }
  }

  it("reports a course lesson by lesson, published or not, without naming learners", async () => {
    const c = await seed("unpublished", "vidA0000001")
    const studentId = new Types.ObjectId()
    await Progress.create({ studentId, courseId: c.id, done: [c.a], last: c.a, at: new Date(Date.now() - 20 * DAY) })
    await Progress.create({ studentId: new Types.ObjectId(), courseId: c.id, done: [c.a, c.b], last: c.b, at: new Date() })
    const res = await request(app).get(`${api}/admin/courses/${c.id}/insights`).set(auth).expect(200)
    expect(res.body.data).toEqual({
      learners: 2, finished: 1, active: 0, stopped: 1, stoppedAfterDays: STOPPED_AFTER_DAYS,
      lessons: [
        { id: String(c.a), position: 1, title: "L1", finished: 2, active: 0, stopped: 0 },
        { id: String(c.b), position: 2, title: "L2", finished: 1, active: 0, stopped: 1 },
      ],
    })
    expect(JSON.stringify(res.body)).not.toContain(String(studentId))
  })

  it("adds each course's own counts to the admin list, and never to the public one", async () => {
    const one = await seed("published", "vidA0000001")
    await seed("published", "vidB0000001")
    await Progress.create({ studentId: new Types.ObjectId(), courseId: one.id, done: [one.a, one.b], last: one.b, at: new Date() })
    await Progress.create({ studentId: new Types.ObjectId(), courseId: one.id, done: [], last: one.a, at: new Date() })
    const list = await request(app).get(`${api}/admin/courses`).set(auth).expect(200)
    const counts = Object.fromEntries(list.body.data.map((c: { title: string; learners: number; finished: number }) => [c.title, [c.learners, c.finished]]))
    expect(counts).toEqual({ vidA0000001: [2, 1], vidB0000001: [0, 0] })
    const open = await request(app).get(`${api}/courses`).expect(200)
    expect(open.body.data).toHaveLength(2)
    for (const c of open.body.data) expect(c).not.toHaveProperty("learners")
  })

  it("needs an admin, and a course that exists", async () => {
    const c = await seed("published", "vidA0000001")
    await request(app).get(`${api}/admin/courses/${c.id}/insights`).expect(401)
    await request(app).get(`${api}/admin/courses/${new Types.ObjectId()}/insights`).set(auth).expect(404)
  })
})
