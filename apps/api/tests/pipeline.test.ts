import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { buildCourse } from "../src/jobs/buildCourse.js"
import { Course, CourseModule, GenerationLog, Lesson } from "../src/models/index.js"
import { LlmError, resetModelHealth } from "../src/providers/llm/index.js"
import { SourceError } from "../src/providers/youtube/youtubeApi.js"
import { fakeCaptions, fakeLlm, fakeSource, fakeVideo, MIN } from "./fakes.js"
import { useTestDb } from "./helpers.js"

async function newCourse() {
  const course = await Course.create({
    title: "Untitled course",
    slug: `draft-${Math.random().toString(36).slice(2)}`,
    source: { type: "playlist", url: "https://www.youtube.com/playlist?list=PLfake00001", youtubeId: "PLfake00001" },
  })
  return course.id as string
}

// A 40-minute video with captions and a 30-minute one without (but with chapters).
const videos = () => [
  fakeVideo("vidA0000001", 40),
  fakeVideo("vidB0000001", 30, [
    { title: "Intro", startSeconds: 0 },
    { title: "Deploying", startSeconds: 12 * MIN },
    { title: "Wrap up", startSeconds: 24 * MIN },
  ]),
]

describe("buildCourse", () => {
  useTestDb()
  beforeEach(() => resetModelHealth())
  afterEach(() => vi.restoreAllMocks())

  it("builds a full course: lessons, modules, notes, details", async () => {
    const courseId = await newCourse()
    const llm = fakeLlm()
    const captions = fakeCaptions({ vidA0000001: 40 })
    const result = await buildCourse(courseId, { fetchSource: async () => fakeSource(videos()), models: [llm], transcriptProviders: [captions] })

    const course = (await Course.findById(courseId))!
    const lessons = await Lesson.find({ courseId }).sort({ position: 1 })
    const modules = await CourseModule.find({ courseId }).sort({ position: 1 })

    expect(result).toEqual({ lessons: lessons.length, modules: modules.length })
    expect(course.generation).toMatchObject({ state: "completed", progress: 100 })
    expect(course.status).toBe("draft")
    expect(course.title).toBe("Express From Zero To Deployed")
    expect(course.slug).toBe("express-from-zero-to-deployed")
    expect(course.level).toBe("beginner")
    expect(course.lessonCount).toBe(lessons.length)
    expect(course.generation!.warnings.join(" ")).toMatch(/1 video has no captions/)

    // Video A: planned by the model, notes written, titles cleaned by the notes step.
    const a = lessons.filter((l) => l.videoId === "vidA0000001")
    expect(a.map((l) => [l.startSeconds, l.endSeconds])).toEqual([[0, 600], [600, 1200], [1200, 1800], [1800, 2400]])
    expect(a.every((l) => l.notesStatus === "written" && l.notes?.sections.length === 1)).toBe(true)
    expect(a[0]!.title).toBe("Clean Topic 00:00:00")

    // Video B: chapters only, marked metadata-only, no notes invented.
    const b = lessons.filter((l) => l.videoId === "vidB0000001")
    expect(b.map((l) => l.title)).toEqual(["Intro", "Deploying", "Wrap up"])
    expect(b.every((l) => l.sourceQuality === "metadata-only" && l.notesStatus === "skipped" && !l.notes)).toBe(true)

    // Positions run across the whole course, and every lesson is in a module.
    expect(lessons.map((l) => l.position)).toEqual([1, 2, 3, 4, 5, 6, 7])
    expect(modules.map((m) => m.title)).toEqual(["Getting started", "Going further"])
    expect(lessons.every((l) => l.moduleId)).toBe(true)

    // The build log has every step, all done.
    const log = await GenerationLog.find({ courseId })
    expect(log.map((l) => l.step)).toEqual(expect.arrayContaining(["metadata", "captions:vidA0000001", "plan:vidA0000001", "lessons", "modules", "lesson:1", "details"]))
    expect(log.every((l) => l.state === "done")).toBe(true)
  })

  it("resumes after a crash without redoing finished steps", async () => {
    const courseId = await newCourse()
    const captions = fakeCaptions({ vidA0000001: 40 })
    const deps = { fetchSource: vi.fn(async () => fakeSource(videos())), transcriptProviders: [captions] }

    // The process dies while saving modules (a database error, not an AI failure).
    const insert = vi.spyOn(CourseModule, "insertMany").mockRejectedValueOnce(new Error("worker crashed"))
    await expect(buildCourse(courseId, { ...deps, models: [fakeLlm()] })).rejects.toThrow("worker crashed")
    expect((await GenerationLog.findOne({ courseId, step: "modules" }))!.state).toBe("failed")
    insert.mockRestore()

    const healthy = fakeLlm()
    await buildCourse(courseId, { ...deps, models: [healthy] })

    expect(deps.fetchSource).toHaveBeenCalledTimes(1)
    expect(captions.fetch).toHaveBeenCalledTimes(2) // once per video, never again
    expect(healthy.calls.lesson_plan).toBeUndefined() // the plan was kept
    expect(healthy.calls.course_modules).toBe(1)
    expect((await Course.findById(courseId))!.generation!.state).toBe("completed")
  })

  it("keeps going when one lesson's notes fail, and warns about it", async () => {
    const courseId = await newCourse()
    const llm = fakeLlm({ notes: (planned) => { if (planned === "Topic 00:10:00") throw new LlmError("model down", false) } })
    await buildCourse(courseId, { fetchSource: async () => fakeSource([fakeVideo("vidA0000001", 40)]), models: [llm], transcriptProviders: [fakeCaptions({ vidA0000001: 40 })] })

    const lessons = await Lesson.find({ courseId }).sort({ position: 1 })
    expect(lessons.map((l) => l.notesStatus)).toEqual(["written", "failed", "written", "written"])
    const course = (await Course.findById(courseId))!
    expect(course.generation!.state).toBe("completed")
    expect(course.generation!.warnings.join(" ")).toMatch(/1 lesson has no notes/)
  })

  it("fails without retrying when no video has captions", async () => {
    const courseId = await newCourse()
    const err = await buildCourse(courseId, { fetchSource: async () => fakeSource(videos()), models: [fakeLlm()], transcriptProviders: [fakeCaptions({})] }).catch((e) => e)
    expect(err.name).toBe("UnrecoverableError")
    expect(err.message).toMatch(/None of these videos have captions/)
  })

  it("fails without retrying when the source is gone, but retries a quota error", async () => {
    const courseId = await newCourse()
    const gone = await buildCourse(courseId, { fetchSource: async () => { throw new SourceError("NOT_FOUND", "gone") } }).catch((e) => e)
    expect(gone.name).toBe("UnrecoverableError")
    await GenerationLog.deleteMany({ courseId })
    const quota = await buildCourse(courseId, { fetchSource: async () => { throw new SourceError("QUOTA_EXCEEDED", "quota") } }).catch((e) => e)
    expect(quota.name).toBe("SourceError")
  })
})
