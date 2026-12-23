import { describe, expect, it } from "vitest"

import { parseChapters } from "../../src/utils/chapters.js"
import { clock, parseIsoDuration, parseTimestamp } from "../../src/utils/time.js"

describe("parseIsoDuration", () => {
  it.each([
    ["PT19M13S", 1153],
    ["PT1H2M3S", 3723],
    ["PT45S", 45],
    ["PT2H", 7200],
    ["P1DT1H", 90000],
    ["P0D", 0],
    ["", 0],
    ["garbage", 0],
  ])("%s → %i", (iso, secs) => expect(parseIsoDuration(iso)).toBe(secs))
})

describe("parseTimestamp / clock", () => {
  it("parses m:ss, mm:ss and h:mm:ss", () => {
    expect(parseTimestamp("0:05")).toBe(5)
    expect(parseTimestamp("12:34")).toBe(754)
    expect(parseTimestamp("1:02:03")).toBe(3723)
    expect(parseTimestamp("1:75")).toBeNull()
    expect(parseTimestamp("abc")).toBeNull()
  })
  it("formats seconds as HH:MM:SS", () => {
    expect(clock(0)).toBe("00:00:00")
    expect(clock(3723.9)).toBe("01:02:03")
  })
})

describe("parseChapters", () => {
  const desc = `Learn Express in one video!

Timestamps:
0:00 Intro
(2:30) Setting up the project
- 15:05 - Routing basics
1:02:15 | Middleware
1:30:00 Wrap up

Follow me on twitter`

  it("reads chapters in the formats YouTube accepts", () => {
    expect(parseChapters(desc, 6000)).toEqual([
      { title: "Intro", startSeconds: 0 },
      { title: "Setting up the project", startSeconds: 150 },
      { title: "Routing basics", startSeconds: 905 },
      { title: "Middleware", startSeconds: 3735 },
      { title: "Wrap up", startSeconds: 5400 },
    ])
  })

  it("reads freeCodeCamp-style lines with an emoji and a hidden zero-width space (regression)", () => {
    const fcc = "Course contents\n⌨️ (00:00\u200B) Introduction \n⌨️ (01:41\u200B) What Is Node \n⌨️ (1:02:56\u200B) Course Requirements \nThanks!"
    expect(parseChapters(fcc, 8000)).toEqual([
      { title: "Introduction", startSeconds: 0 },
      { title: "What Is Node", startSeconds: 101 },
      { title: "Course Requirements", startSeconds: 3776 },
    ])
  })

  it("reads titles written before the timestamp", () => {
    expect(parseChapters("Intro 0:00\nSetup - 2:00\nWrap up (9:00)", 600).map((c) => c.title)).toEqual(["Intro", "Setup", "Wrap up"])
  })

  it("ignores sentences that merely mention a time", () => {
    expect(parseChapters("0:00 Intro\nskip to 3:00 if you know this\n4:00 Setup\n8:00 End", 600).map((c) => c.title)).toEqual(["Intro", "Setup", "End"])
  })

  it("needs at least three chapters", () => {
    expect(parseChapters("0:00 Intro\n5:00 Outro", 600)).toEqual([])
  })

  it("needs the first chapter at 0:00", () => {
    expect(parseChapters("0:10 A\n5:00 B\n9:00 C", 600)).toEqual([])
  })

  it("needs chapters at least 10 seconds apart and in order", () => {
    expect(parseChapters("0:00 A\n0:05 B\n9:00 C", 600)).toEqual([])
    expect(parseChapters("0:00 A\n9:00 B\n5:00 C", 600)).toEqual([])
  })

  it("rejects a last chapter that starts within 10 seconds of the end", () => {
    expect(parseChapters("0:00 A\n3:00 B\n9:55 C", 600)).toEqual([])
  })
})
