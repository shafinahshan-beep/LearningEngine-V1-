import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import { CourseGenerator, GenerateError, LlmError, type GeneratorConfig, type LlmModel, type SourceMeta, type TranscriptProvider } from "../src/index.js"
import { fakeCaptions, fakeLlm, fakeSource, fakeVideo, fakeYouTube, MIN, resetModelHealth } from "./fakes.js"

const VIDEO = "https://youtu.be/vidA0000001"
const PLAYLIST = "https://www.youtube.com/playlist?list=PLfake00001"

// A 40-minute video with captions and a 30-minute one without (but with chapters).
const videos = () => [
  fakeVideo("vidA0000001", 40),
  fakeVideo("vidB0000001", 30, [
    { title: "Intro", startSeconds: 0 },
    { title: "Deploying", startSeconds: 12 * MIN },
    { title: "Wrap up", startSeconds: 24 * MIN },
  ]),
]

function setup(source: SourceMeta, config: Partial<GeneratorConfig> = {}) {
  const youtube = fakeYouTube(source)
  vi.stubGlobal("fetch", youtube)
  const llm = fakeLlm()
  const generator = new CourseGenerator({ youtubeApiKey: "key", models: [llm], transcriptProviders: [fakeCaptions({ vidA0000001: 40 })], ...config })
  return { generator, llm, youtube }
}

beforeEach(() => resetModelHealth())
afterEach(() => vi.unstubAllGlobals())

describe("generate", () => {
  it("turns a video into a complete course", async () => {
    const { generator } = setup(fakeSource([videos()[0]!]))
    const course = await generator.generate({ url: `${VIDEO}?t=30` })

    expect(course).toMatchObject({
      title: "Express From Zero To Deployed",
      description: "Learn Express.",
      overview: "Overview.",
      targetAudience: "Beginners.",
      level: "beginner",
      prerequisites: ["JavaScript"],
      learningObjectives: ["Build an API"],
      thumbnailUrl: "https://i.ytimg.com/vidA0000001.jpg",
      totalSeconds: 40 * MIN,
      source: { type: "video", youtubeId: "vidA0000001", url: "https://www.youtube.com/watch?v=vidA0000001", channelTitle: "Chan" },
      warnings: [],
    })
    expect(course.modules.map((m) => [m.position, m.title, m.learningObjectives])).toEqual([[1, "Getting started", ["Set up"]]])
    const lessons = course.modules[0]!.lessons
    expect(lessons.map((l) => [l.position, l.startSeconds, l.endSeconds])).toEqual([[1, 0, 600], [2, 600, 1200], [3, 1200, 1800], [4, 1800, 2400]])
    expect(lessons[0]).toEqual({
      position: 1,
      videoId: "vidA0000001",
      startSeconds: 0,
      endSeconds: 600,
      title: "Clean Topic 00:00:00",
      summary: "About 00:00:00",
      sourceQuality: "transcript",
      notesStatus: "written",
      notes: {
        overview: "What this covers.",
        sections: [{ heading: "Idea", bullets: ["one", "two"], code: null }],
        keyTerms: [{ term: "route", definition: "a path" }],
        takeaways: ["remember this"],
      },
    })
  })

  it("returns plain JSON, with nothing lost when it is saved to a file", async () => {
    const { generator } = setup(fakeSource(videos()))
    const course = await generator.generate({ url: PLAYLIST })
    expect(JSON.parse(JSON.stringify(course))).toStrictEqual(course)
  })

  it("numbers lessons across a playlist, and writes no notes for a video without captions", async () => {
    const { generator } = setup({ ...fakeSource(videos()), skipped: 2 })
    const course = await generator.generate({ url: PLAYLIST })

    expect(course.source).toEqual({ type: "playlist", youtubeId: "PLfake00001", url: PLAYLIST, channelTitle: "Chan" })
    expect(course.modules.map((m) => m.title)).toEqual(["Getting started", "Going further"])
    const lessons = course.modules.flatMap((m) => m.lessons)
    expect(lessons.map((l) => l.position)).toEqual([1, 2, 3, 4, 5, 6, 7])
    const b = lessons.filter((l) => l.videoId === "vidB0000001")
    expect(b.map((l) => [l.title, l.sourceQuality, l.notesStatus, l.notes])).toEqual([
      ["Intro", "metadata-only", "skipped", null],
      ["Deploying", "metadata-only", "skipped", null],
      ["Wrap up", "metadata-only", "skipped", null],
    ])
    expect(course.warnings).toEqual([
      "1 video has no captions; their lessons follow chapters only and have no notes.",
      "2 private, deleted or live videos were left out.",
    ])
  })

  it("keeps going when one lesson's notes fail", async () => {
    const llm = fakeLlm({ notes: (planned) => { if (planned === "Topic 00:10:00") throw new LlmError("model down", false) } })
    const { generator } = setup(fakeSource([videos()[0]!]), { models: [llm] })
    const course = await generator.generate({ url: VIDEO })

    const lessons = course.modules.flatMap((m) => m.lessons)
    expect(lessons.map((l) => l.notesStatus)).toEqual(["written", "failed", "written", "written"])
    expect(lessons[1]).toMatchObject({ title: "Topic 00:10:00", notes: null })
    expect(course.warnings).toEqual(["1 lesson has no notes because the AI failed. Rebuild to retry them."])
  })

  it("writes no notes where there is almost no speech", async () => {
    // Captions only cover the first 10 minutes.
    const partial: TranscriptProvider = {
      name: "yt",
      fetch: async () => ({ language: "en", kind: "manual", chunks: Array.from({ length: 20 }, (_, i) => ({ text: `speech line number ${i} with some words`, offsetMs: i * 30_000 })) }),
    }
    const { generator, llm } = setup(fakeSource([videos()[0]!]), { transcriptProviders: [partial] })
    const course = await generator.generate({ url: VIDEO })

    expect(course.modules.flatMap((m) => m.lessons).map((l) => l.notesStatus)).toEqual(["written", "skipped", "skipped", "skipped"])
    expect(llm.calls.lesson_notes).toBe(1)
    expect(course.warnings[0]).toMatch(/3 lessons have too little speech/)
  })

  it("still returns a course from chapters when the AI is down", async () => {
    const down = { id: "down", chat: async () => { throw new LlmError("down", false) } }
    const { generator } = setup(fakeSource([fakeVideo("vidA0000001", 40)], "Video vidA0000001"), { models: [down] })
    const course = await generator.generate({ url: VIDEO })

    expect(course).toMatchObject({ title: "Video vidA0000001", description: "", level: "all-levels", prerequisites: [], learningObjectives: [] })
    const lessons = course.modules.flatMap((m) => m.lessons)
    expect(lessons.length).toBeGreaterThan(1)
    expect(lessons.every((l) => l.notesStatus === "failed")).toBe(true)
  })

  it("names a one-module course's module after the final title", async () => {
    const { generator } = setup(fakeSource([fakeVideo("vidA0000001", 10)]))
    const course = await generator.generate({ url: VIDEO })
    expect(course.modules.map((m) => m.title)).toEqual(["Express From Zero To Deployed"])
  })

  it("keeps the title and level it was given", async () => {
    const { generator } = setup(fakeSource([fakeVideo("vidA0000001", 10)]))
    const course = await generator.generate({ url: VIDEO, title: "  My course ", level: "advanced" })
    expect(course).toMatchObject({ title: "My course", level: "advanced", description: "Learn Express." })
    expect(course.modules.map((m) => m.title)).toEqual(["My course"])
  })

  it("asks for captions in the configured language, or else the video's own", async () => {
    const own = fakeCaptions({ vidA0000001: 40 })
    await setup(fakeSource([videos()[0]!]), { transcriptProviders: [own] }).generator.generate({ url: VIDEO })
    expect(own.fetch).toHaveBeenCalledWith("vidA0000001", "en")

    const german = fakeCaptions({ vidA0000001: 40 })
    await setup(fakeSource([videos()[0]!]), { transcriptProviders: [german], transcriptLanguage: "de" }).generator.generate({ url: VIDEO })
    expect(german.fetch).toHaveBeenCalledWith("vidA0000001", "de")
  })

  it("reports progress that only goes up and ends at 100", async () => {
    const { generator } = setup(fakeSource(videos()))
    const seen: { stage: string; percent: number }[] = []
    await generator.generate({ url: PLAYLIST }, { onProgress: (p) => seen.push(p) })

    const percents = seen.map((p) => p.percent)
    expect(percents).toEqual([...percents].sort((a, b) => a - b))
    expect(percents.at(-1)).toBe(100)
    expect(new Set(seen.map((p) => p.stage))).toEqual(
      new Set(["Reading the YouTube source", "Reading captions", "Planning lessons", "Grouping lessons into modules", "Writing lesson notes", "Writing the course description", "Done"])
    )
  })
})

describe("when generate can't make a course", () => {
  it("rejects anything that isn't a YouTube link, before using the network", async () => {
    const { generator, youtube } = setup(fakeSource(videos()))
    const err = await generator.generate({ url: "https://example.com/watch?v=vidA0000001" }).catch((e) => e)
    expect(err).toBeInstanceOf(GenerateError)
    expect(err.code).toBe("BAD_URL")
    expect(youtube).not.toHaveBeenCalled()
  })

  it("passes on YouTube's own problems", async () => {
    const { generator } = setup(fakeSource([fakeVideo("vidA0000001", 21 * 60)]))
    await expect(generator.generate({ url: VIDEO })).rejects.toMatchObject({ name: "SourceError", code: "TOO_LARGE" })
  })

  it("stops before using the AI when no video has captions", async () => {
    const { generator, llm } = setup(fakeSource(videos()), { transcriptProviders: [fakeCaptions({})] })
    await expect(generator.generate({ url: PLAYLIST })).rejects.toMatchObject({ name: "GenerateError", code: "NO_CAPTIONS" })
    expect(llm.calls).toEqual({})
  })

  it("names the video whose captions can't be read, before using the AI", async () => {
    const blocked: TranscriptProvider = { name: "yt", fetch: async () => { throw new Error("blocked by YouTube") } }
    const { generator, llm } = setup(fakeSource([videos()[0]!]), { transcriptProviders: [blocked] })
    const err = await generator.generate({ url: VIDEO }).catch((e) => e)
    expect(err).toMatchObject({ name: "GenerateError", code: "CAPTIONS_FAILED", message: 'Couldn\'t read the captions of "Video vidA0000001": yt: blocked by YouTube' })
    expect(llm.calls).toEqual({})
  })

  it.each([1, 2, 3])("never has more than %i AI requests running, even with several long videos", async (concurrency) => {
    const llm = fakeLlm()
    let running = 0
    let most = 0
    const slow: LlmModel = {
      id: llm.id,
      chat: async (req) => {
        most = Math.max(most, ++running)
        await new Promise((done) => setTimeout(done, 2))
        return llm.chat(req).finally(() => running--)
      },
    }
    const long = [fakeVideo("vidA0000001", 180), fakeVideo("vidB0000001", 180), fakeVideo("vidC0000001", 180)]
    const captions = fakeCaptions({ vidA0000001: 180, vidB0000001: 180, vidC0000001: 180 })
    const { generator } = setup(fakeSource(long), { models: [slow], transcriptProviders: [captions], concurrency })
    await generator.generate({ url: PLAYLIST })
    expect(most).toBe(concurrency)
  })

  it("still runs, one request at a time, with a limit of 0", async () => {
    const { generator } = setup(fakeSource([videos()[0]!]), { concurrency: 0 })
    expect((await generator.generate({ url: VIDEO })).warnings).toEqual([])
  })

  it("needs at least one AI model", () => {
    expect(() => new CourseGenerator({ youtubeApiKey: "key", models: [] })).toThrow(/at least one AI model/)
  })
})
