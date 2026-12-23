import { Queue } from "bullmq"
import type { Response } from "express"
import request from "supertest"
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import type { TranscriptProvider } from "@learning-engine/course-generator"
import { fakeCaptions, fakeLlm, fakeSource, fakeVideo, resetModelHealth } from "@learning-engine/course-generator/testing"

import { createApp } from "../src/app.js"
import { fetchTranscript } from "../src/generator.js"
import { buildCourse } from "../src/jobs/buildCourse.js"
import { closeQueue, courseQueue } from "../src/jobs/queue.js"
import { errorHandler } from "../src/middleware/errorHandler.js"
import { Course, GenerationLog, Lesson } from "../src/models/index.js"
import { buildStatus, startGeneration } from "../src/services/generation.service.js"
import { ADMIN, createAdmin, useTestDb } from "./helpers.js"

const app = createApp()

describe("transcript providers", () => {
  afterEach(() => vi.useRealTimers())

  it("gives up on a provider that never answers and tries the next one", async () => {
    vi.useFakeTimers()
    const hung: TranscriptProvider = { name: "hung", fetch: () => new Promise(() => {}) }
    const good: TranscriptProvider = { name: "good", fetch: async () => ({ language: "en", kind: "manual", chunks: [{ text: "hello", offsetMs: 0 }] }) }
    const result = fetchTranscript("aaaaaaaaaaa", [hung, good])
    await vi.advanceTimersByTimeAsync(61_000)
    expect(await result).toMatchObject({ provider: "good", lines: "[00:00:00] hello" })
  })
})

describe("error responses", () => {
  const res = () => {
    const r = { statusCode: 0, body: null as unknown, status(c: number) { r.statusCode = c; return r }, json(b: unknown) { r.body = b; return r } }
    return r
  }

  it("reports a database outage as 503, not 500", () => {
    const r = res()
    const err = Object.assign(new Error("Operation `courses.find()` buffering timed out after 10000ms"), { name: "MongooseError" })
    errorHandler(err, { path: "/x" } as never, r as unknown as Response, () => {})
    expect(r.statusCode).toBe(503)
    expect(r.body).toMatchObject({ error: { code: "DATABASE_UNAVAILABLE" } })
  })

  it("does not trust X-Forwarded-For unless a proxy is configured", () => {
    expect(app.get("trust proxy")).toBe(0)
  })
})

describe("generation under failure", () => {
  useTestDb()
  let token = ""
  beforeAll(async () => {
    await courseQueue().obliterate({ force: true })
  })
  afterAll(async () => {
    await courseQueue().obliterate({ force: true })
    await closeQueue()
  })
  beforeEach(async () => {
    resetModelHealth()
    await createAdmin()
    token = (await request(app).post("/api/v1/auth/login").send(ADMIN)).body.data.token
  })
  afterEach(() => vi.restoreAllMocks())

  it("answers 503 at once when Redis is down, and leaves the course rebuildable", async () => {
    vi.spyOn(Queue.prototype, "add").mockRejectedValueOnce(new Error("Stream isn't writeable and enableOfflineQueue options is false"))
    const res = await request(app).post("/api/v1/admin/courses/generate").set("Authorization", `Bearer ${token}`).send({ url: "https://youtu.be/vidA0000001" }).expect(503)
    expect(res.body.error.code).toBe("QUEUE_UNAVAILABLE")

    const course = (await Course.findOne({ "source.youtubeId": "vidA0000001" }))!
    expect(course.generation).toMatchObject({ state: "failed", error: expect.stringMatching(/Rebuild once Redis is back/) })

    // Once Redis is back, a rebuild queues it normally.
    await request(app).post(`/api/v1/admin/courses/${course.id}/rebuild`).set("Authorization", `Bearer ${token}`).expect(202)
  })

  it("returns one course for two simultaneous requests with the same link", async () => {
    const [a, b] = await Promise.all([startGeneration({ url: "https://youtu.be/vidB0000001" }), startGeneration({ url: "https://www.youtube.com/watch?v=vidB0000001" })])
    expect(a.courseId).toBe(b.courseId)
    expect(await Course.countDocuments({ "source.youtubeId": "vidB0000001" })).toBe(1)
  })

  it("reports a waiting build with no worker, and steps cut off by a crash as interrupted", async () => {
    const { courseId } = await startGeneration({ url: "https://youtu.be/vidC0000001" })
    const waiting = await buildStatus(courseId)
    expect(waiting).toMatchObject({ running: true, noWorker: true, workers: 0 })

    // A worker died mid-step: the job is gone, the log row still says "running".
    await courseQueue().obliterate({ force: true })
    await Course.updateOne({ _id: courseId }, { "generation.state": "writing" })
    await GenerationLog.create({ courseId, step: "lesson:1", label: "Writing lesson 1", state: "running", startedAt: new Date() })
    const crashed = await buildStatus(courseId)
    expect(crashed).toMatchObject({ running: false, stalled: true, noWorker: false })
    expect(crashed.log.find((r) => r.step === "lesson:1")!.state).toBe("interrupted")
  })
})

describe("build failures the admin can act on", () => {
  useTestDb()
  beforeEach(() => resetModelHealth())

  async function newCourse() {
    const c = await Course.create({ title: "x", slug: `draft-${Math.random().toString(36).slice(2)}`, source: { type: "video", url: "https://youtu.be/vidA0000001", youtubeId: "vidA0000001" } })
    return c.id as string
  }

  it("names the video when its captions can't be read", async () => {
    const broken: TranscriptProvider = { name: "yt", fetch: async () => { throw new Error("blocked by YouTube") } }
    const err = await buildCourse(await newCourse(), { fetchSource: async () => fakeSource([fakeVideo("vidA0000001", 30)]), models: [fakeLlm()], transcriptProviders: [broken] }).catch((e) => e)
    expect(err.name).toBe("BuildError")
    expect(err.message).toBe('Couldn\'t read the captions of "Video vidA0000001": yt: blocked by YouTube')
  })

  it("skips notes for lessons with almost no speech instead of inventing them", async () => {
    // Captions only cover the first 10 minutes of a 40-minute video.
    const partial: TranscriptProvider = {
      name: "yt",
      fetch: async () => ({ language: "en", kind: "manual", chunks: Array.from({ length: 20 }, (_, i) => ({ text: `speech line number ${i} with some words`, offsetMs: i * 30_000 })) }),
    }
    const llm = fakeLlm()
    const courseId = await newCourse()
    await buildCourse(courseId, { fetchSource: async () => fakeSource([fakeVideo("vidA0000001", 40)]), models: [llm], transcriptProviders: [partial] })

    const lessons = await Lesson.find({ courseId }).sort({ position: 1 })
    expect(lessons[0]!.notesStatus).toBe("written")
    expect(lessons.slice(1).every((l) => l.notesStatus === "skipped" && !l.notes)).toBe(true)
    expect(llm.calls.lesson_notes).toBe(1)
    const course = (await Course.findById(courseId))!
    expect(course.generation!.warnings.join(" ")).toMatch(/too little speech/)
  })

  it("still builds when every video has captions (control)", async () => {
    const courseId = await newCourse()
    await buildCourse(courseId, { fetchSource: async () => fakeSource([fakeVideo("vidA0000001", 25)]), models: [fakeLlm()], transcriptProviders: [fakeCaptions({ vidA0000001: 25 })] })
    expect((await Course.findById(courseId))!.generation!.state).toBe("completed")
  })
})
