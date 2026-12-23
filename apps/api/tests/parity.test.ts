/**
 * The server's build job and generate() run the same steps in two places: one saves each step, the
 * other keeps everything in memory. These tests fail if they stop making the same course.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  CourseGenerator,
  LlmError,
  playlistUrl,
  watchUrl,
  type ChatRequest,
  type GeneratedCourse,
  type GenerateInput,
  type LlmModel,
  type SourceMeta,
  type TranscriptProvider,
} from "@learning-engine/course-generator"
import { fakeCaptions, fakeLlm, fakeSource, fakeVideo, fakeYouTube, MIN, resetModelHealth } from "@learning-engine/course-generator/testing"

import { fetchSource } from "../src/generator.js"
import { buildCourse } from "../src/jobs/buildCourse.js"
import { Course, CourseModule, Lesson } from "../src/models/index.js"
import { useTestDb } from "./helpers.js"

type Scenario = {
  source: SourceMeta
  captions: () => TranscriptProvider
  llm?: () => LlmModel
  title?: string
  level?: GenerateInput["level"]
  /** Something this scenario must produce, so it can't quietly stop testing what it is for. */
  shows: (course: Omit<GeneratedCourse, "source">) => void
}

const chapters = [
  { title: "Intro", startSeconds: 0 },
  { title: "Deploying", startSeconds: 12 * MIN },
  { title: "Wrap up", startSeconds: 24 * MIN },
]
const lessonsOf = (course: Omit<GeneratedCourse, "source">) => course.modules.flatMap((m) => m.lessons)

/** Captions that stop early, so the rest of the video is almost silent. */
const captionsUntil = (minutes: number): TranscriptProvider => ({
  name: "partial",
  fetch: async () => ({ language: "en", kind: "manual", chunks: Array.from({ length: minutes * 2 }, (_, i) => ({ text: `speech line number ${i} with some words`, offsetMs: i * 30_000 })) }),
})

const scenarios: Record<string, Scenario> = {
  "a playlist with a video without captions, private videos and a lesson whose notes fail": {
    source: { ...fakeSource([fakeVideo("vidA0000001", 40), fakeVideo("vidB0000001", 30, chapters)]), description: "Long description. ".repeat(300), skipped: 2 },
    captions: () => fakeCaptions({ vidA0000001: 40 }),
    llm: () => fakeLlm({ notes: (planned) => { if (planned === "Topic 00:10:00") throw new LlmError("down", false) } }),
    shows: (course) => {
      expect(new Set(lessonsOf(course).map((l) => l.notesStatus))).toEqual(new Set(["written", "failed", "skipped"]))
      expect(course.modules).toHaveLength(2)
      expect(course.warnings).toHaveLength(3)
    },
  },
  "a long video planned in several parts": {
    source: fakeSource([fakeVideo("vidA0000001", 180)]),
    captions: () => fakeCaptions({ vidA0000001: 180 }),
    shows: (course) => expect(lessonsOf(course).length).toBeGreaterThan(12),
  },
  "a short video with one module": {
    source: fakeSource([fakeVideo("vidA0000001", 10)]),
    captions: () => fakeCaptions({ vidA0000001: 10 }),
    shows: (course) => expect(course.modules.map((m) => m.title)).toEqual(["Express From Zero To Deployed"]),
  },
  "a given title and level": {
    source: fakeSource([fakeVideo("vidA0000001", 10)]),
    captions: () => fakeCaptions({ vidA0000001: 10 }),
    title: "My course",
    level: "advanced",
    shows: (course) => expect([course.title, course.level, course.modules[0]!.title]).toEqual(["My course", "advanced", "My course"]),
  },
  "a video that goes silent": {
    source: fakeSource([fakeVideo("vidA0000001", 40)]),
    captions: () => captionsUntil(10),
    shows: (course) => expect(course.warnings.join()).toMatch(/too little speech/),
  },
  "the AI being down": {
    source: fakeSource([fakeVideo("vidA0000001", 40), fakeVideo("vidB0000001", 30, chapters)]),
    captions: () => fakeCaptions({ vidA0000001: 40, vidB0000001: 30 }),
    llm: () => ({ id: "down", chat: async () => { throw new LlmError("down", false) } }),
    shows: (course) => {
      // The last one is six minutes long: too few of these captions for notes, so the AI isn't asked.
      expect(lessonsOf(course).map((l) => [(l.endSeconds - l.startSeconds) / MIN, l.notesStatus])).toEqual([
        [40 / 3, "failed"], [40 / 3, "failed"], [40 / 3, "failed"], [12, "failed"], [12, "failed"], [6, "skipped"],
      ])
    },
  },
}

/** Keeps every request the AI gets. Several run at once, so they are compared in sorted order. */
function recorded(model: LlmModel) {
  const requests: string[] = []
  const chat = (req: ChatRequest) => {
    requests.push(JSON.stringify(req))
    return model.chat(req)
  }
  return { model: { id: model.id, chat }, requests: () => requests.sort() }
}

/** The saved course, in the shape generate() returns. */
async function savedCourse(courseId: string): Promise<Omit<GeneratedCourse, "source">> {
  const [course, modules, lessons] = await Promise.all([
    Course.findById(courseId).lean(),
    CourseModule.find({ courseId }).sort({ position: 1 }).lean(),
    Lesson.find({ courseId }).sort({ position: 1 }).lean(),
  ])
  const { title, description, overview, targetAudience, level, prerequisites, learningObjectives, thumbnailUrl, totalSeconds, generation } = course!
  const saved = {
    title, description, overview, targetAudience, level, prerequisites, learningObjectives, thumbnailUrl, totalSeconds,
    modules: modules.map((m) => ({
      position: m.position,
      title: m.title,
      description: m.description,
      learningObjectives: m.learningObjectives,
      lessons: lessons
        .filter((l) => String(l.moduleId) === String(m._id))
        .map(({ position, videoId, startSeconds, endSeconds, title, summary, sourceQuality, notesStatus, notes }) => ({
          position, videoId, startSeconds, endSeconds, title, summary, sourceQuality, notesStatus, notes,
        })),
    })),
    warnings: generation!.warnings,
  }
  return JSON.parse(JSON.stringify(saved))
}

describe("the server and generate() make the same course", () => {
  useTestDb()
  beforeEach(() => resetModelHealth())
  afterEach(() => vi.unstubAllGlobals())

  it.each(Object.entries(scenarios))("%s", async (_, { source, captions, llm = () => fakeLlm(), title, level, shows }) => {
    vi.stubGlobal("fetch", fakeYouTube(source))
    const { type } = source
    const youtubeId = type === "playlist" ? source.youtubeId : source.videos[0]!.youtubeId
    const url = type === "playlist" ? playlistUrl(youtubeId) : watchUrl(youtubeId)

    const forServer = recorded(llm())
    const { id } = await Course.create({
      title: title ?? "Untitled course",
      slug: "draft-parity",
      level: level ?? "all-levels",
      source: { type, url, youtubeId },
      generation: { titleProvided: Boolean(title), levelProvided: Boolean(level) },
    })
    await buildCourse(id, { fetchSource, models: [forServer.model], transcriptProviders: [captions()] })
    const saved = await savedCourse(id)

    resetModelHealth()
    const forPackage = recorded(llm())
    const generator = new CourseGenerator({ youtubeApiKey: "key", models: [forPackage.model], transcriptProviders: [captions()] })
    const { source: from, ...generated } = await generator.generate({ url, title, level })

    shows(generated)
    expect(generated).toEqual(saved)
    expect(from).toEqual({ type, youtubeId, url, channelTitle: source.channelTitle })
    expect(forPackage.requests()).toEqual(forServer.requests())
  })
})
