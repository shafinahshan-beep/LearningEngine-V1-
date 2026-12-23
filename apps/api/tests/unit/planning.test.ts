import { beforeEach, describe, expect, it, vi } from "vitest"
import { clock, LlmError, type LlmModel } from "@learning-engine/course-generator"
import { resetModelHealth } from "@learning-engine/course-generator/testing"

import { generateJson } from "../../src/generator.js"
import { fallbackModules, planModules, repairModules } from "../../src/services/planning/modules.js"
import { groupChapters, planVideo, resolveStart } from "../../src/services/planning/planVideo.js"
import { assertTiles, planningWindows, repairPlan, splitEvenly } from "../../src/services/planning/repair.js"
import type { PlannedLesson, PlanVideo } from "../../src/services/planning/types.js"
import { z } from "zod"

const MIN = 60
const HOUR = 3600

/** Transcript with one line every 30 seconds. */
const transcript = (seconds: number) =>
  Array.from({ length: Math.floor(seconds / 30) }, (_, i) => {
    const s = i * 30
    const hh = String(Math.floor(s / 3600)).padStart(2, "0")
    const mm = String(Math.floor((s % 3600) / 60)).padStart(2, "0")
    const ss = String(s % 60).padStart(2, "0")
    return `[${hh}:${mm}:${ss}] words at ${s}`
  }).join("\n")

const secs = (hms: string) => hms.split(":").reduce((t, n) => t * 60 + Number(n), 0)

/** The window the planner asked about, read back from the prompt. */
function windowFromPrompt(user: string): { from: number; to: number } {
  const part = /part of the video, from (\d\d:\d\d:\d\d) to (\d\d:\d\d:\d\d)/.exec(user)
  if (part) return { from: secs(part[1]!), to: secs(part[2]!) }
  const [, len] = /whole video \((\d\d:\d\d:\d\d) long\)/.exec(user)!
  return { from: 0, to: secs(len!) }
}

/** A fake model that answers each planning prompt with lessons every `everySeconds` in the asked window. */
function fakePlanner(everySeconds: number, id = "fake:planner"): LlmModel & { calls: number } {
  const model = {
    id,
    calls: 0,
    async chat(req: { user: string }) {
      model.calls++
      const { from, to } = windowFromPrompt(req.user)
      const lessons = []
      for (let s = from; s < to; s += everySeconds) lessons.push({ title: `Topic at ${s}`, summary: "s", start: clock(s), firstWords: "" })
      return { text: JSON.stringify({ lessons }) }
    },
  }
  return model
}

const failing = (id = "fake:down", retryable = false): LlmModel => ({
  id,
  chat: vi.fn(async () => {
    throw new LlmError("down", retryable)
  }),
})

const video = (durationSeconds: number, chapters: PlanVideo["chapters"] = []): PlanVideo => ({
  youtubeId: "aaaaaaaaaaa",
  title: "Big tutorial",
  durationSeconds,
  chapters,
})

const lengths = (lessons: PlannedLesson[]) => lessons.map((l) => l.endSeconds - l.startSeconds)

describe("planningWindows", () => {
  it("cuts an 8-hour video into ~30-minute windows that tile it", () => {
    const windows = planningWindows(video(8 * HOUR))
    expect(windows).toHaveLength(16)
    expect(windows[0]!.from).toBe(0)
    expect(windows.at(-1)!.to).toBe(8 * HOUR)
    windows.slice(1).forEach((w, i) => expect(w.from).toBe(windows[i]!.to))
  })

  it("moves a cut onto a chapter start within 3 minutes", () => {
    const windows = planningWindows(video(HOUR, [
      { title: "a", startSeconds: 0 },
      { title: "b", startSeconds: 28 * MIN },
      { title: "c", startSeconds: 45 * MIN },
    ]))
    expect(windows).toEqual([{ from: 0, to: 28 * MIN }, { from: 28 * MIN, to: HOUR }])
  })

  it("keeps a short video as one window", () => {
    expect(planningWindows(video(20 * MIN))).toEqual([{ from: 0, to: 20 * MIN }])
  })
})

describe("repairPlan", () => {
  const w = { from: 600, to: 3000 }

  it("sorts, clamps, forces the first start, derives ends and tiles the window", () => {
    const lessons = repairPlan(
      [
        { title: "C", summary: "", startSeconds: 2000.4 },
        { title: "A", summary: "", startSeconds: 640 },
        { title: "B", summary: "", startSeconds: 1300 },
        { title: "Late", summary: "", startSeconds: 99_999 }, // clamped to 2999, then too short → merged
      ],
      "v",
      w
    )
    expect(lessons.map((l) => [l.title, l.startSeconds, l.endSeconds])).toEqual([
      ["A", 600, 1300],
      ["B", 1300, 2000],
      ["C", 2000, 3000],
    ])
    assertTiles(lessons, w)
  })

  it("snaps starts to chapter starts within 90 seconds", () => {
    const lessons = repairPlan(
      [
        { title: "A", summary: "", startSeconds: 600 },
        { title: "B", summary: "", startSeconds: 1250 },
      ],
      "v",
      w,
      [{ title: "ch", startSeconds: 1320 }]
    )
    expect(lessons[1]!.startSeconds).toBe(1320)
  })

  it("merges pieces under 4 minutes, including a short first piece", () => {
    const lessons = repairPlan(
      [
        { title: "Tiny intro", summary: "", startSeconds: 600 },
        { title: "Real start", summary: "", startSeconds: 660 },
        { title: "Middle", summary: "", startSeconds: 1500 },
        { title: "Blip", summary: "", startSeconds: 2300 },
        { title: "End", summary: "", startSeconds: 2400 },
      ],
      "v",
      w
    )
    expect(lessons.map((l) => l.title)).toEqual(["Real start", "Middle", "End"])
    expect(lessons[0]!.startSeconds).toBe(600)
    expect(Math.min(...lengths(lessons))).toBeGreaterThanOrEqual(240)
  })

  it("survives an empty or nonsense proposal", () => {
    const lessons = repairPlan([{ title: "x", summary: "", startSeconds: Number.NaN }], "v", w)
    assertTiles(lessons, w)
  })
})

describe("splitEvenly", () => {
  it("splits into equal parts that tile the original", () => {
    const parts = splitEvenly({ videoId: "v", startSeconds: 0, endSeconds: 3000, title: "T", summary: "", sourceQuality: "transcript" }, 3)
    expect(parts.map((p) => [p.startSeconds, p.endSeconds, p.title])).toEqual([
      [0, 1000, "T (part 1 of 3)"],
      [1000, 2000, "T (part 2 of 3)"],
      [2000, 3000, "T (part 3 of 3)"],
    ])
  })
})

describe("generateJson", () => {
  const schema = z.object({ n: z.number() })
  beforeEach(() => resetModelHealth())

  it("skips a model that just failed all its retries instead of retrying it again", async () => {
    const down = failing("down-model", true)
    const good: LlmModel = { id: "good", chat: async () => ({ text: '{"n":1}' }) }
    await generateJson({ system: "s", user: "u", schema, schemaName: "x", models: [down, good] })
    expect(down.chat).toHaveBeenCalledTimes(3)
    await generateJson({ system: "s", user: "u", schema, schemaName: "x", models: [down, good] })
    expect(down.chat).toHaveBeenCalledTimes(3) // skipped the second time
  }, 15_000)

  it("sends a bad answer back once with what was wrong", async () => {
    const replies = ["not json", JSON.stringify({ n: 3 })]
    const model: LlmModel = { id: "m", chat: vi.fn(async () => ({ text: replies.shift()! })) }
    const result = await generateJson({ system: "s", user: "u", schema, schemaName: "x", models: [model] })
    expect(result).toEqual({ value: { n: 3 }, model: "m" })
    const second = (model.chat as ReturnType<typeof vi.fn>).mock.calls[1]![0]
    expect(second.followUp.user).toMatch(/not valid JSON/)
  })

  it("moves to the next model when one keeps failing", async () => {
    const good: LlmModel = { id: "good", chat: async () => ({ text: '```json\n{"n":1}\n```' }) }
    const result = await generateJson({ system: "s", user: "u", schema, schemaName: "x", models: [failing(), good] })
    expect(result.model).toBe("good")
  })

  it("retries transient errors before giving up on a model", async () => {
    let calls = 0
    const flaky: LlmModel = {
      id: "flaky",
      chat: async () => {
        if (++calls < 2) throw new LlmError("429", true)
        return { text: '{"n":2}' }
      },
    }
    expect((await generateJson({ system: "s", user: "u", schema, schemaName: "x", models: [flaky] })).value).toEqual({ n: 2 })
  })

  it("throws LlmError when every model fails", async () => {
    await expect(generateJson({ system: "s", user: "u", schema, schemaName: "x", models: [failing("a"), failing("b")] })).rejects.toBeInstanceOf(LlmError)
  })
})

describe("planVideo", () => {
  const opts = (models: LlmModel[]) => ({ courseTitle: "Course", models })

  it("joins short neighbouring lessons from the model into 8–15 minute ones", async () => {
    const v = video(HOUR)
    const { lessons } = await planVideo(v, transcript(HOUR), opts([fakePlanner(5 * MIN)]))
    assertTiles(lessons, { from: 0, to: HOUR })
    expect(lengths(lessons).every((s) => s >= 8 * MIN && s <= 15 * MIN)).toBe(true)
    expect(lessons[0]!.title).toBe("Topic at 0 · Topic at 300")
    expect(lessons[0]!.summary).toBe("s s")
  })

  it("plans a 3.5-hour tutorial into 8–15 minute lessons with no gaps or overlaps", async () => {
    const v = video(3.5 * HOUR)
    const planner = fakePlanner(10 * MIN)
    const { lessons, stats } = await planVideo(v, transcript(v.durationSeconds), opts([planner]))

    assertTiles(lessons, { from: 0, to: v.durationSeconds })
    expect(lessons).toHaveLength(21)
    expect(lengths(lessons).every((s) => s >= 4 * MIN && s <= 18 * MIN)).toBe(true)
    expect(stats).toEqual({ models: ["fake:planner"], fallbackWindows: 0, evenSplits: 0 })
    expect(planner.calls).toBe(7) // one per 30-minute window
  })

  it("re-plans lessons that come back too long, then splits evenly as a last resort", async () => {
    const v = video(HOUR)
    const lazy = fakePlanner(HOUR) // always one lesson for the whole range
    const { lessons, stats } = await planVideo(v, transcript(v.durationSeconds), opts([lazy]))

    assertTiles(lessons, { from: 0, to: HOUR })
    expect(Math.max(...lengths(lessons))).toBeLessThanOrEqual(18 * MIN)
    expect(stats.evenSplits).toBeGreaterThan(0)
  })

  it("falls back to chapters when every model fails", async () => {
    const chapters = [0, 12, 25, 40, 52].map((m, i) => ({ title: `Chapter ${i + 1}`, startSeconds: m * MIN }))
    const v = video(HOUR, chapters)
    const { lessons, stats } = await planVideo(v, transcript(HOUR), opts([failing()]))

    assertTiles(lessons, { from: 0, to: HOUR })
    expect(lessons.map((l) => l.title)).toEqual(["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4", "Chapter 5"])
    expect(stats.fallbackWindows).toBeGreaterThan(0)
  })

  it("continues the chapter in a window that starts mid-chapter when only some windows fall back", async () => {
    const chapters = [0, 12, 25, 40, 52].map((m, i) => ({ title: `Chapter ${i + 1}`, startSeconds: m * MIN }))
    const v = video(HOUR, chapters)
    // Answers the first window, fails the second.
    let call = 0
    const halfDown: LlmModel = {
      id: "fake:half",
      chat: async (req) => {
        if (call++ > 0 && !req.followUp) throw new LlmError("down", false)
        if (req.followUp) throw new LlmError("down", false)
        return { text: JSON.stringify({ lessons: [{ title: "Setup", summary: "", start: "00:00:00", firstWords: "" }, { title: "Basics", summary: "", start: "00:15:00", firstWords: "" }] }) }
      },
    }
    const { lessons, stats } = await planVideo(v, transcript(HOUR), opts([halfDown]))
    assertTiles(lessons, { from: 0, to: HOUR })
    expect(stats.fallbackWindows).toBe(1)
    expect(lessons.map((l) => l.title)).toContain("Chapter 3 (continued)")
    expect(lessons.map((l) => l.title)).not.toContain("Big tutorial")
  })

  it("plans a video without a transcript from its chapters, marked metadata-only, without calling the LLM", async () => {
    const model = failing()
    const v = video(40 * MIN, [0, 15, 28].map((m, i) => ({ title: `Part ${i}`, startSeconds: m * MIN })))
    const { lessons } = await planVideo(v, "", opts([model]))

    expect(lessons.map((l) => [l.title, l.startSeconds])).toEqual([["Part 0", 0], ["Part 1", 900], ["Part 2", 1680]])
    expect(lessons.every((l) => l.sourceQuality === "metadata-only")).toBe(true)
    expect(model.chat).not.toHaveBeenCalled()
  })

  it("splits a long video with no transcript and no chapters evenly", async () => {
    const { lessons } = await planVideo(video(HOUR), "", opts([]))
    expect(lessons).toHaveLength(4)
    expect(lengths(lessons)).toEqual([900, 900, 900, 900])
  })

  it("keeps a video under 12 minutes as one lesson", async () => {
    const v = video(10 * MIN)
    const { lessons } = await planVideo(v, transcript(v.durationSeconds), opts([fakePlanner(5 * MIN)]))
    expect(lessons).toHaveLength(1)
    expect([lessons[0]!.startSeconds, lessons[0]!.endSeconds]).toEqual([0, 600])
  })
})

describe("resolveStart", () => {
  const lines = "[03:00:18] so next we talk about comments\n[03:12:41] alright now let's read a file in python\n[03:20:00] alright now let's read a file in python again"

  it("finds the line by its words, even when the stated time is wrong (regression: model used the window end)", () => {
    expect(resolveStart({ start: "03:28:13", firstWords: "now let's read a file in" }, lines)).toBe(secs("03:20:00"))
    expect(resolveStart({ start: "03:12:00", firstWords: "Alright, now let's read a file" }, lines)).toBe(secs("03:12:41"))
  })

  it("falls back to the stated time when the words aren't found", () => {
    expect(resolveStart({ start: "[03:05:00]", firstWords: "words not in the transcript" }, lines)).toBe(secs("03:05:00"))
    expect(Number.isNaN(resolveStart({ start: "soon", firstWords: "nope nope nope" }, lines))).toBe(true)
  })
})

describe("planVideo rejects a lesson placed at the end of the window", () => {
  it("sends it back, and accepts the corrected answer", async () => {
    const replies = [
      { lessons: [{ title: "Comments", summary: "", start: "00:00:00", firstWords: "" }, { title: "Files", summary: "", start: "00:20:00", firstWords: "" }] },
      { lessons: [{ title: "Comments", summary: "", start: "00:00:00", firstWords: "" }, { title: "Files", summary: "", start: "00:10:00", firstWords: "" }] },
    ]
    const asked: string[] = []
    const model: LlmModel = { id: "m", chat: async (req) => { if (req.followUp) asked.push(req.followUp.user); return { text: JSON.stringify(replies.shift()) } } }
    const { lessons } = await planVideo(video(20 * MIN), transcript(20 * MIN), { courseTitle: "C", models: [model] })
    expect(asked[0]).toMatch(/"Files" starts at the very end/)
    expect(lessons.map((l) => [l.title, l.startSeconds])).toEqual([["Comments", 0], ["Files", 600]])
  })
})

describe("groupChapters", () => {
  const ch = (mins: number[]) => mins.map((m) => ({ title: `C${m}`, summary: "", startSeconds: m * MIN }))

  it("joins short neighbouring chapters until about 8 minutes, never over 15", () => {
    // 0-3, 3-6, 6-10, 10-25 (15 min alone), 25-29, 29-33, 33-36, 36-40, 40-60
    const grouped = groupChapters(ch([0, 3, 6, 10, 25, 29, 33, 36, 40]), 60 * MIN)
    expect(grouped.map((g) => [g.title, g.startSeconds / MIN])).toEqual([
      ["C0 · C3 · C6", 0],
      ["C10", 10],
      ["C25 · C29", 25],
      ["C33 · C36", 33],
      ["C40", 40],
    ])
  })

  it("names groups of four or more by their first chapter", () => {
    expect(groupChapters(ch([0, 1, 2, 3, 4]), 9 * MIN)[0]!.title).toBe("C0 and 4 more")
  })
})

describe("modules", () => {
  const lessons = (n: number, videos = 1): PlannedLesson[] =>
    Array.from({ length: n }, (_, i) => ({
      videoId: `v${Math.floor((i * videos) / n)}`,
      startSeconds: i * 600,
      endSeconds: (i + 1) * 600,
      title: `L${i + 1}`,
      summary: "",
      sourceQuality: "transcript" as const,
    }))
  const m = (start: number, title = `M${start}`) => ({ startsAtLessonPosition: start, title, description: "", learningObjectives: [] })

  it("repairs module starts into contiguous ranges covering every lesson", () => {
    const repaired = repairModules([m(9), m(0), m(4), m(4), m(20)], 12)
    // 9, 0→1, 4, 4 (dupe), 20→12; then the one-lesson module at 12 merges into the one before it.
    expect(repaired.map((r) => [r.fromPosition, r.toPosition])).toEqual([[1, 3], [4, 8], [9, 12]])
  })

  it("merges one-lesson modules and splits oversized ones", () => {
    expect(repairModules([m(1), m(2), m(3)], 8).map((r) => [r.fromPosition, r.toPosition])).toEqual([[1, 2], [3, 8]])
    expect(repairModules([m(1), m(2)], 8).map((r) => [r.fromPosition, r.toPosition])).toEqual([[1, 8]])
    const big = repairModules([m(1, "Everything")], 25)
    expect(big.map((r) => [r.fromPosition, r.toPosition])).toEqual([[1, 8], [9, 17], [18, 25]])
    expect(big[1]!.title).toBe("Everything (part 2)")
  })

  it("falls back to one module per playlist video", () => {
    const titles = new Map([["v0", "Intro video"], ["v1", "Second video"], ["v2", "Third video"]])
    const modules = fallbackModules(lessons(9, 3), titles)
    expect(modules.map((x) => [x.fromPosition, x.toPosition, x.title])).toEqual([
      [1, 3, "Intro video"],
      [4, 6, "Second video"],
      [7, 9, "Third video"],
    ])
  })

  it("falls back to groups of about six for a single long video", () => {
    const modules = fallbackModules(lessons(30), new Map())
    expect(modules).toHaveLength(5)
    expect(modules.at(-1)!.toPosition).toBe(30)
  })

  it("numbers fixed-size fallback modules", () => {
    expect(fallbackModules(lessons(12), new Map()).map((m) => m.title)).toEqual(["Section 1", "Section 2"])
  })

  it("asks the model and repairs its answer", async () => {
    const model: LlmModel = {
      id: "fake:modules",
      chat: async () => ({ text: JSON.stringify({ modules: [m(1, "Basics"), m(5, "Routing"), m(9, "Deploy")] }) }),
    }
    const { modules, model: used } = await planModules(lessons(12), { courseTitle: "C", videoTitles: new Map(), models: [model] })
    expect(used).toBe("fake:modules")
    expect(modules.map((x) => [x.fromPosition, x.toPosition, x.title])).toEqual([[1, 4, "Basics"], [5, 8, "Routing"], [9, 12, "Deploy"]])
  })

  it("makes a short course a single module without asking the model", async () => {
    const model = failing()
    const { modules } = await planModules(lessons(3), { courseTitle: "Tiny course", videoTitles: new Map(), models: [model] })
    expect(modules).toEqual([{ fromPosition: 1, toPosition: 3, title: "Tiny course", description: "", learningObjectives: [] }])
    expect(model.chat).not.toHaveBeenCalled()
  })
})
