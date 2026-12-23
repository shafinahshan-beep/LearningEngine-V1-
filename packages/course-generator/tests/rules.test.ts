import { describe, expect, it } from "vitest"

import { canHaveNotes, courseWarnings, hasEnoughSpeech, moduleSharesCourseTitle } from "../src/rules.js"

describe("which lessons get notes", () => {
  it("leaves out lessons made without captions", () => {
    expect(canHaveNotes({ sourceQuality: "transcript" })).toBe(true)
    expect(canHaveNotes({ sourceQuality: "metadata-only" })).toBe(false)
  })

  it("needs 300 characters of speech, not counting times and extra spaces", () => {
    expect(hasEnoughSpeech(`[00:00:00] ${"a".repeat(300)}`)).toBe(true)
    expect(hasEnoughSpeech(`[00:00:00] ${"a".repeat(299)}`)).toBe(false)
    expect(hasEnoughSpeech(Array.from({ length: 60 }, (_, i) => `[00:00:${String(i).padStart(2, "0")}]    la  `).join("\n"))).toBe(false)
    expect(hasEnoughSpeech("")).toBe(false)
  })
})

describe("moduleSharesCourseTitle", () => {
  it("is true only for a single module still named after the course", () => {
    expect(moduleSharesCourseTitle([{ title: "Express" }], "Express")).toBe(true)
    expect(moduleSharesCourseTitle([{ title: "Basics" }], "Express")).toBe(false)
    expect(moduleSharesCourseTitle([{ title: "Express" }, { title: "Basics" }], "Express")).toBe(false)
    expect(moduleSharesCourseTitle([], "Express")).toBe(false)
  })
})

describe("courseWarnings", () => {
  it("says nothing when nothing went wrong", () => {
    expect(courseWarnings({ videosWithoutCaptions: 0, lessonsFailed: 0, lessonsTooQuiet: 0, videosLeftOut: 0 })).toEqual([])
  })

  it("describes one of each", () => {
    expect(courseWarnings({ videosWithoutCaptions: 1, lessonsFailed: 1, lessonsTooQuiet: 1, videosLeftOut: 1 })).toEqual([
      "1 video has no captions; their lessons follow chapters only and have no notes.",
      "1 lesson has no notes because the AI failed. Rebuild to retry them.",
      "1 lesson has too little speech for notes (music or silence?). Check it, or write notes by hand.",
      "1 private, deleted or live video was left out.",
    ])
  })

  it("describes several of each", () => {
    expect(courseWarnings({ videosWithoutCaptions: 2, lessonsFailed: 3, lessonsTooQuiet: 4, videosLeftOut: 5 })).toEqual([
      "2 videos have no captions; their lessons follow chapters only and have no notes.",
      "3 lessons have no notes because the AI failed. Rebuild to retry them.",
      "4 lessons have too little speech for notes (music or silence?). Check them, or write notes by hand.",
      "5 private, deleted or live videos were left out.",
    ])
  })
})
