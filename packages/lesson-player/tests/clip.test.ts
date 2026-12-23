import { describe, expect, it } from "vitest"

import { clipLength, clock, embedUrl, isOver, toLessonTime, toVideoTime } from "../src/clip"

// A topic of 2:13 somewhere inside a 12-minute video.
const clip = { videoId: "vidA0000001", startSeconds: 150, endSeconds: 283 }

describe("a lesson as its own video", () => {
  it("is as long as its topic, and starts at 0:00", () => {
    expect(clock(clipLength(clip))).toBe("2:13")
    expect(toLessonTime(clip, 150)).toBe(0)
    expect(toLessonTime(clip, 210)).toBe(60)
  })

  it("never goes outside the topic", () => {
    expect([toVideoTime(clip, -5), toVideoTime(clip, 60), toVideoTime(clip, 9999)]).toEqual([150, 210, 283])
    expect([toLessonTime(clip, 0), toLessonTime(clip, 700)]).toEqual([0, 133])
  })

  it("is over just before the next topic can be heard", () => {
    expect([isOver(clip, 282), isOver(clip, 282.8), isOver(clip, 283)]).toEqual([false, true, true])
  })

  it("hides YouTube's own controls, which would show the full video", () => {
    const url = new URL(embedUrl(clip, "https://learn.example"))
    expect(url.origin + url.pathname).toBe("https://www.youtube-nocookie.com/embed/vidA0000001")
    expect(Object.fromEntries(url.searchParams)).toMatchObject({ autoplay: "1", controls: "0", disablekb: "1", fs: "0", start: "150", origin: "https://learn.example" })
  })
})

it("writes times the way a video does", () => {
  expect([0, 9, 133, 3730].map(clock)).toEqual(["0:00", "0:09", "2:13", "1:02:10"])
})
