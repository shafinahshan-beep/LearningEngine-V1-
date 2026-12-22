import type { Worker } from "bullmq"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { courseQueue, closeQueue } from "../src/jobs/queue.js"
import { resetModelHealth } from "../src/providers/llm/index.js"
import { startCourseWorker } from "../src/jobs/worker.js"
import { Course } from "../src/models/index.js"
import { buildStatus, rebuild, startGeneration } from "../src/services/generation.service.js"
import { fakeCaptions, fakeLlm, fakeSource, fakeVideo } from "./fakes.js"
import { useTestDb } from "./helpers.js"

const until = async (check: () => Promise<boolean>, ms = 20_000) => {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (await check()) return
    await new Promise((r) => setTimeout(r, 100))
  }
  throw new Error("timed out")
}

describe("course generation through the queue", () => {
  useTestDb()
  let worker: Worker

  beforeAll(async () => {
    resetModelHealth()
    await courseQueue().obliterate({ force: true })
    worker = startCourseWorker({
      fetchSource: async () => fakeSource([fakeVideo("vidA0000001", 25)], "Queue course"),
      models: [fakeLlm()],
      transcriptProviders: [fakeCaptions({ vidA0000001: 25 })],
    })
  })
  afterAll(async () => {
    await worker.close()
    await courseQueue().obliterate({ force: true })
    await closeQueue()
  })

  const url = "https://www.youtube.com/watch?v=vidA0000001"

  it("queues a build that the worker completes, and reports progress", async () => {
    const started = await startGeneration({ url, category: "Backend" })
    expect(started.status).toBe("queued")

    await until(async () => (await Course.findById(started.courseId))!.generation!.state === "completed")
    const status = await buildStatus(started.courseId)
    expect(status).toMatchObject({ running: false, stalled: false, generation: { progress: 100 } })
    expect(status.log.length).toBeGreaterThan(5)
    expect((await Course.findById(started.courseId))!.category).toBe("Backend")
  })

  it("returns the existing course for the same link instead of building it twice", async () => {
    const first = await startGeneration({ url })
    await until(async () => (await Course.findById(first.courseId))!.generation!.state === "completed")
    const again = await startGeneration({ url: "https://youtu.be/vidA0000001" })
    expect(again).toMatchObject({ courseId: first.courseId, status: "exists" })
    expect(await Course.countDocuments()).toBe(1)
  })

  it("flags a stalled build and resumes it on rebuild", async () => {
    const first = await startGeneration({ url })
    await until(async () => (await Course.findById(first.courseId))!.generation!.state === "completed")
    // Simulate a worker that died mid-build: the course says "writing" but no job exists.
    await Course.updateOne({ _id: first.courseId }, { $set: { "generation.state": "writing", "generation.jobId": "gone" } })
    expect((await buildStatus(first.courseId)).stalled).toBe(true)

    const resumed = await rebuild(first.courseId)
    expect(resumed.jobId).toMatch(/-2$/)
    await until(async () => (await Course.findById(first.courseId))!.generation!.state === "completed")
    expect((await buildStatus(first.courseId)).stalled).toBe(false)
  })

  it("rejects links that aren't YouTube", async () => {
    await expect(startGeneration({ url: "https://example.com/video" })).rejects.toMatchObject({ status: 400 })
  })
})
