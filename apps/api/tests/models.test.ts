import mongoose from "mongoose"
import { describe, expect, it } from "vitest"

import { Course, Lesson } from "../src/models/index.js"
import { useTestDb } from "./helpers.js"

const source = { type: "playlist", url: "https://www.youtube.com/playlist?list=PL123", youtubeId: "PL123" } as const

describe("models", () => {
  useTestDb()

  it("creates a course as a draft by default", async () => {
    const course = await Course.create({ title: "Node.js", slug: "nodejs", source })
    expect(course.status).toBe("draft")
    expect(course.generation?.state).toBe("queued")
  })

  it("refuses a second course for the same source", async () => {
    await Course.create({ title: "A", slug: "a", source })
    await expect(Course.create({ title: "B", slug: "b", source })).rejects.toMatchObject({ code: 11000 })
  })

  it("refuses a lesson whose end is not after its start", async () => {
    const lesson = new Lesson({
      courseId: new mongoose.Types.ObjectId(),
      position: 1,
      videoId: "abc",
      startSeconds: 600,
      endSeconds: 600,
      title: "Routing",
    })
    await expect(lesson.validate()).rejects.toThrow(/endSeconds must be greater/)
  })

  it("refuses two lessons at the same position in one course", async () => {
    const courseId = new mongoose.Types.ObjectId()
    const base = { courseId, position: 1, videoId: "abc", startSeconds: 0, endSeconds: 60, title: "Intro" }
    await Lesson.create(base)
    await expect(Lesson.create(base)).rejects.toMatchObject({ code: 11000 })
  })
})
