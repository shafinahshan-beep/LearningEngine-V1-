import { describe, expect, it } from "vitest"

import {
  chunksToLines,
  lastLineSeconds,
  lineSeconds,
  normalizeManualTranscript,
  parseSubtitleFile,
  sliceLines,
} from "../../src/utils/transcriptLines.js"

const lines = [
  "[00:00:00] welcome",
  "[00:09:59] end of intro",
  "[00:10:00] routing starts",
  "[00:20:00] middleware",
].join("\n")

describe("transcript lines", () => {
  it("formats chunks as sorted, cleaned [HH:MM:SS] lines", () => {
    expect(
      chunksToLines([
        { text: "second   line\n here", offsetMs: 12_500 },
        { text: "first &amp; foremost", offsetMs: 8_000 },
        { text: "   ", offsetMs: 20_000 },
      ])
    ).toBe("[00:00:08] first & foremost\n[00:00:12] second line here")
  })

  it("reads a line's start second", () => {
    expect(lineSeconds("[01:02:03] hi")).toBe(3723)
    expect(lineSeconds("hi")).toBeNull()
  })

  it("slices [from, to) by start time", () => {
    expect(sliceLines(lines, 0, 600)).toBe("[00:00:00] welcome\n[00:09:59] end of intro")
    expect(sliceLines(lines, 600, 1200)).toBe("[00:10:00] routing starts")
    expect(sliceLines(lines, 5000, 6000)).toBe("")
  })

  it("finds the last line's time", () => {
    expect(lastLineSeconds(lines)).toBe(1200)
    expect(lastLineSeconds("")).toBe(0)
  })
})

describe("manual transcripts", () => {
  const srt = `1
00:00:01,000 --> 00:00:03,500
Hello <i>everyone</i>

2
00:01:02,250 --> 00:01:05,000
today we build an API
`
  const vtt = `WEBVTT

NOTE this is a comment

00:00:01.000 --> 00:00:03.000 align:start
hello world

00:00:03.000 --> 00:00:05.000
hello world how are

00:00:05.000 --> 00:00:07.000
hello world how are you
`

  it("parses SRT", () => {
    expect(parseSubtitleFile(srt)).toEqual([
      { text: "Hello everyone", offsetMs: 1000 },
      { text: "today we build an API", offsetMs: 62_250 },
    ])
  })

  it("parses VTT and strips rolling repeats", () => {
    expect(normalizeManualTranscript(vtt)).toBe(
      "[00:00:01] hello world\n[00:00:03] how are\n[00:00:05] you"
    )
  })

  it("accepts already-formatted lines and drops everything else", () => {
    expect(normalizeManualTranscript("[00:00:01] a\nrandom note\n[00:00:05] b")).toBe(
      "[00:00:01] a\n[00:00:05] b"
    )
  })

  it("returns empty for text with no timestamps", () => {
    expect(normalizeManualTranscript("just some words")).toBe("")
  })
})
