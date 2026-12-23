import { beforeEach, describe, expect, it, vi } from "vitest"

import { generateJson, LlmError, resetModelHealth, type LlmModel } from "../src/llm/index.js"
import { fallbackModules, planModules, repairModules } from "../src/planning/modules.js"
import { groupChapters, planVideo, resolveStart } from "../src/planning/planVideo.js"
import { assertTiles, planningWindows, repairPlan, splitEvenly } from "../src/planning/repair.js"
import type { PlannedLesson, PlanVideo } from "../src/planning/types.js"
import { clock } from "../src/utils/time.js"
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
  it("cuts an 8-hour video into ~15-minute windows that tile it", () => {
    const windows = planningWindows(video(8 * HOUR))
    expect(windows).toHaveLength(32)
    expect(windows[0]!.from).toBe(0)
    expect(windows.at(-1)!.to).toBe(8 * HOUR)
    windows.slice(1).forEach((w, i) => expect(w.from).toBe(windows[i]!.to))
  })

  it("moves a cut onto a chapter start within 2 minutes", () => {
    const windows = planningWindows(video(30 * MIN, [
      { title: "a", startSeconds: 0 },
      { title: "b", startSeconds: 14 * MIN },
      { title: "c", startSeconds: 22 * MIN },
    ]))
    expect(windows).toEqual([{ from: 0, to: 14 * MIN }, { from: 14 * MIN, to: 30 * MIN }])
  })

  it("keeps a short video as one window", () => {
    expect(planningWindows(video(12 * MIN))).toEqual([{ from: 0, to: 12 * MIN }])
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

  it("snaps starts to chapter starts within 30 seconds, but not further", () => {
    const lessons = repairPlan(
      [
        { title: "A", summary: "", startSeconds: 600 },
        { title: "B", summary: "", startSeconds: 1300 },
        { title: "C", summary: "", startSeconds: 2000 },
      ],
      "v",
      w,
      [{ title: "near", startSeconds: 1320 }, { title: "far", startSeconds: 2060 }]
    )
    expect(lessons.map((l) => l.startSeconds)).toEqual([600, 1320, 2000])
  })

  it("merges pieces under a minute, including a short first piece, and keeps a 2:13 topic", () => {
    const lessons = repairPlan(
      [
        { title: "Tiny intro", summary: "", startSeconds: 600 },
        { title: "Real start", summary: "", startSeconds: 640 },
        { title: "Middle", summary: "", startSeconds: 1500 },
        { title: "Blip", summary: "", startSeconds: 1633 },
        { title: "End", summary: "", startSeconds: 1680 },
      ],
      "v",
      w
    )
    expect(lessons.map((l) => [l.title, l.startSeconds])).toEqual([["Real start", 600], ["Middle", 1500], ["End", 1680]])
    expect(repairPlan([{ title: "A", summary: "", startSeconds: 600 }, { title: "Loops", summary: "", startSeconds: 1000 }, { title: "C", summary: "", startSeconds: 1133 }], "v", w)[1]).toMatchObject({ title: "Loops", startSeconds: 1000, endSeconds: 1133 })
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

  it("turns a 12-minute video into one short lesson per topic, each exactly as long as its topic", async () => {
    const starts = ["00:00:00", "00:02:30", "00:04:43", "00:08:00"]
    const model: LlmModel = { id: "m", chat: async () => ({ text: JSON.stringify({ lessons: starts.map((start, i) => ({ title: `Topic ${i + 1}`, summary: "", start, firstWords: "" })) }) }) }
    const { lessons } = await planVideo(video(12 * MIN), transcript(12 * MIN), opts([model]))
    expect(lessons.map((l) => [l.title, clock(l.endSeconds - l.startSeconds)])).toEqual([
      ["Topic 1", "00:02:30"],
      ["Topic 2", "00:02:13"],
      ["Topic 3", "00:03:17"],
      ["Topic 4", "00:04:00"],
    ])
  })

  it("tells the model how many lessons to expect", async () => {
    const asked: string[] = []
    const planner = fakePlanner(3 * MIN)
    const model: LlmModel = { id: "m", chat: (req) => { asked.push(req.user); return planner.chat(req) } }
    await planVideo(video(12 * MIN), transcript(12 * MIN), opts([model]))
    expect(asked[0]).toContain("Expect about 4 lessons, and make at least 3.")
  })

  it("joins neighbouring pieces from the model that are too short for a topic", async () => {
    const { lessons } = await planVideo(video(HOUR), transcript(HOUR), opts([fakePlanner(70)]))
    assertTiles(lessons, { from: 0, to: HOUR })
    expect(lengths(lessons).every((s) => s >= 75 && s <= 5 * MIN)).toBe(true)
    expect(lessons[0]!.title).toBe("Topic at 0 · Topic at 70")
    expect(lessons[0]!.summary).toBe("s s")
  })

  it("plans a 3.5-hour tutorial into short lessons with no gaps or overlaps", async () => {
    const v = video(3.5 * HOUR)
    const planner = fakePlanner(3 * MIN)
    const { lessons, stats } = await planVideo(v, transcript(v.durationSeconds), opts([planner]))

    assertTiles(lessons, { from: 0, to: v.durationSeconds })
    expect(lessons).toHaveLength(70)
    expect(lengths(lessons).every((s) => s === 3 * MIN)).toBe(true)
    expect(stats).toEqual({ models: ["fake:planner"], fallbackWindows: 0, evenSplits: 0 })
    expect(planner.calls).toBe(14 + 13) // one per 15-minute window, and one per edge between them
  })

  /** Answers with fixed topics, whatever part of the video it is asked about, like a model that reads well. */
  const reader = (topics: [title: string, start: number][], asked: { from: number; to: number }[] = []): LlmModel => ({
    id: "reader",
    chat: async ({ user }) => {
      const w = windowFromPrompt(user)
      asked.push(w)
      const inside = topics.filter(([, start]) => start >= w.from && start < w.to)
      if (inside[0]?.[1] !== w.from) inside.unshift(["Rest of something", w.from])
      return { text: JSON.stringify({ lessons: inside.map(([title, start]) => ({ title, summary: "", start: clock(start), firstWords: "" })) }) }
    },
  })

  it("puts a topic back together when the edge of a window cuts it in two", async () => {
    const asked: { from: number; to: number }[] = []
    const topics: [string, number][] = [0, 4, 8, 13, 17, 21, 26].map((m, i) => [`T${i + 1}`, m * MIN])
    const { lessons } = await planVideo(video(30 * MIN), transcript(30 * MIN), opts([reader(topics, asked)]))
    expect(lessons.map((l) => [l.title, l.startSeconds])).toEqual(topics) // T4 runs from 13 to 17, across the edge at 15
    expect(asked).toEqual([{ from: 0, to: 15 * MIN }, { from: 15 * MIN, to: 30 * MIN }, { from: 13 * MIN, to: 17 * MIN }])
  })

  it("leaves a window edge alone when it is the start of a chapter", async () => {
    const asked: { from: number; to: number }[] = []
    const topics: [string, number][] = [0, 5, 10, 15, 20, 25].map((m, i) => [`T${i + 1}`, m * MIN])
    await planVideo(video(30 * MIN, [{ title: "a", startSeconds: 0 }, { title: "b", startSeconds: 15 * MIN }]), transcript(30 * MIN), opts([reader(topics, asked)]))
    expect(asked).toHaveLength(2)
  })

  it("looks again at a lesson over 6 minutes, and keeps it if it really is one topic", async () => {
    const asked: { from: number; to: number }[] = []
    const { lessons } = await planVideo(video(12 * MIN), transcript(12 * MIN), opts([reader([["A", 0], ["Long one", 5 * MIN]], asked)]))
    expect(asked).toEqual([{ from: 0, to: 12 * MIN }, { from: 5 * MIN, to: 12 * MIN }])
    expect(lessons.map((l) => [l.title, l.startSeconds])).toEqual([["A", 0], ["Long one", 5 * MIN]])
  })

  it("keeps the first plan when planning a stretch again fails", async () => {
    const good = reader([["A", 0], ["B", 5 * MIN]])
    let calls = 0
    const model: LlmModel = { id: "m", chat: async (req) => { if (++calls > 1) throw new LlmError("down", false); return good.chat(req) } }
    const { lessons, stats } = await planVideo(video(12 * MIN), transcript(12 * MIN), opts([model]))
    expect(lessons.map((l) => l.title)).toEqual(["A", "B"])
    expect(stats.fallbackWindows).toBe(0)
  })

  it("re-plans lessons that come back too long, then splits evenly as a last resort", async () => {
    const v = video(HOUR)
    const lazy = fakePlanner(HOUR) // always one lesson for the whole range
    const { lessons, stats } = await planVideo(v, transcript(v.durationSeconds), opts([lazy]))

    assertTiles(lessons, { from: 0, to: HOUR })
    expect(Math.max(...lengths(lessons))).toBeLessThanOrEqual(8 * MIN)
    expect(stats.evenSplits).toBeGreaterThan(0)
  })

  it("falls back to chapters when every model fails", async () => {
    const chapters = [0, 4, 9, 15, 22].map((m, i) => ({ title: `Chapter ${i + 1}`, startSeconds: m * MIN }))
    const v = video(28 * MIN, chapters)
    const { lessons, stats } = await planVideo(v, transcript(28 * MIN), opts([failing()]))

    assertTiles(lessons, { from: 0, to: 28 * MIN })
    expect(lessons.map((l) => l.title)).toEqual(["Chapter 1", "Chapter 2", "Chapter 3", "Chapter 4", "Chapter 5"])
    expect(stats.fallbackWindows).toBeGreaterThan(0)
  })

  it("continues the chapter in a window that starts mid-chapter when only some windows fall back", async () => {
    const chapters = [0, 6, 12, 20, 25].map((m, i) => ({ title: `Chapter ${i + 1}`, startSeconds: m * MIN }))
    const v = video(30 * MIN, chapters)
    // Answers the first window, fails the second.
    let call = 0
    const halfDown: LlmModel = {
      id: "fake:half",
      chat: async (req) => {
        if (call++ > 0 && !req.followUp) throw new LlmError("down", false)
        if (req.followUp) throw new LlmError("down", false)
        return { text: JSON.stringify({ lessons: [{ title: "Setup", summary: "", start: "00:00:00", firstWords: "" }, { title: "Basics", summary: "", start: "00:07:00", firstWords: "" }] }) }
      },
    }
    const { lessons, stats } = await planVideo(v, transcript(30 * MIN), opts([halfDown]))
    assertTiles(lessons, { from: 0, to: 30 * MIN })
    expect(stats.fallbackWindows).toBe(1)
    expect(lessons.map((l) => l.title)).toContain("Chapter 3 (continued)")
    expect(lessons.map((l) => l.title)).not.toContain("Big tutorial")
  })

  it("plans a video without a transcript from its chapters, marked metadata-only, without calling the LLM", async () => {
    const model = failing()
    const v = video(20 * MIN, [0, 6, 13].map((m, i) => ({ title: `Part ${i}`, startSeconds: m * MIN })))
    const { lessons } = await planVideo(v, "", opts([model]))

    expect(lessons.map((l) => [l.title, l.startSeconds])).toEqual([["Part 0", 0], ["Part 1", 360], ["Part 2", 780]])
    expect(lessons.every((l) => l.sourceQuality === "metadata-only")).toBe(true)
    expect(model.chat).not.toHaveBeenCalled()
  })

  it("splits a long video with no transcript and no chapters evenly", async () => {
    const { lessons } = await planVideo(video(HOUR), "", opts([]))
    expect(lessons).toHaveLength(12)
    expect(lengths(lessons).every((s) => s === 5 * MIN)).toBe(true)
  })

  it("keeps a video under 4 minutes as one lesson", async () => {
    const v = video(3 * MIN)
    const { lessons } = await planVideo(v, transcript(v.durationSeconds), opts([fakePlanner(MIN)]))
    expect(lessons).toHaveLength(1)
    expect([lessons[0]!.startSeconds, lessons[0]!.endSeconds]).toEqual([0, 180])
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
      { lessons: [{ title: "Comments", summary: "", start: "00:00:00", firstWords: "" }, { title: "Files", summary: "", start: "00:12:00", firstWords: "" }] },
      { lessons: [{ title: "Comments", summary: "", start: "00:00:00", firstWords: "" }, { title: "Files", summary: "", start: "00:06:00", firstWords: "" }] },
    ]
    const asked: string[] = []
    const model: LlmModel = { id: "m", chat: async (req) => { if (req.followUp) asked.push(req.followUp.user); return { text: JSON.stringify(replies.shift()) } } }
    const { lessons } = await planVideo(video(12 * MIN), transcript(12 * MIN), { courseTitle: "C", models: [model] })
    expect(asked[0]).toMatch(/"Files" starts at the very end/)
    expect(lessons.map((l) => [l.title, l.startSeconds])).toEqual([["Comments", 0], ["Files", 360]])
  })
})

describe("groupChapters", () => {
  const ch = (mins: number[]) => mins.map((m) => ({ title: `C${m}`, summary: "", startSeconds: m * MIN }))

  it("joins chapters under 75 seconds with the next, never over 5 minutes, and leaves the rest alone", () => {
    // 0-1, 1-3, 3-5.5, 5.5-10, 10-11, 11-15.5 (too long to join), 15.5-20
    const grouped = groupChapters(ch([0, 1, 3, 5.5, 10, 11, 15.5]), 20 * MIN)
    expect(grouped.map((g) => [g.title, g.startSeconds / MIN])).toEqual([
      ["C0 · C1", 0],
      ["C3", 3],
      ["C5.5", 5.5],
      ["C10", 10],
      ["C11", 11],
      ["C15.5", 15.5],
    ])
  })

  it("names groups of four or more by their first chapter", () => {
    expect(groupChapters(ch([0, 0.3, 0.6, 0.9, 1.2]), 4 * MIN)[0]!.title).toBe("C0 and 4 more")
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
    const big = repairModules([m(1, "Everything")], 30)
    expect(big.map((r) => [r.fromPosition, r.toPosition])).toEqual([[1, 10], [11, 20], [21, 30]])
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

  it("falls back to groups of about eight for a single long video", () => {
    const modules = fallbackModules(lessons(40), new Map())
    expect(modules).toHaveLength(5)
    expect(modules.at(-1)!.toPosition).toBe(40)
  })

  it("numbers fixed-size fallback modules", () => {
    expect(fallbackModules(lessons(16), new Map()).map((m) => m.title)).toEqual(["Section 1", "Section 2"])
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

  it("leaves out the summaries of a very long course, so the list still fits the model", async () => {
    let asked = ""
    const model: LlmModel = { id: "m", chat: async (req) => { asked = req.user; return { text: JSON.stringify({ modules: [m(1), m(200)] }) } } }
    const long = lessons(400).map((l) => ({ ...l, summary: "What the learner will understand. ".repeat(4) }))
    await planModules(long, { courseTitle: "C", videoTitles: new Map(), models: [model] })
    expect(asked).toContain("400. L400")
    expect(asked).not.toContain("What the learner")
    await planModules(long.slice(0, 50), { courseTitle: "C", videoTitles: new Map(), models: [model] })
    expect(asked).toContain("50. L50: What the learner")
  })

  it("makes a short course a single module without asking the model", async () => {
    const model = failing()
    const { modules } = await planModules(lessons(3), { courseTitle: "Tiny course", videoTitles: new Map(), models: [model] })
    expect(modules).toEqual([{ fromPosition: 1, toPosition: 3, title: "Tiny course", description: "", learningObjectives: [] }])
    expect(model.chat).not.toHaveBeenCalled()
  })
})
