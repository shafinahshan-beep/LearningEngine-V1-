import { describe, expect, it } from "vitest"

import { markLesson, parseProgress, recentCourses, resumeLesson, sendable, visitLesson } from "./progress"

const lessons = ["a", "b", "c"].map((id) => ({ id }))

describe("parseProgress", () => {
  it("survives missing, broken and foreign data", () => {
    for (const raw of [null, "", "{oops", "null", "[]", "3", '{"c":null}', '{"c":{"done":"a"}}']) expect(parseProgress(raw)).toEqual({})
  })

  it("keeps valid courses and drops invalid parts", () => {
    expect(parseProgress('{"c":{"done":["a",1],"last":5}}')).toEqual({ c: { done: ["a"], last: null, at: 0 } })
  })

  it("round-trips what is saved", () => {
    const p = markLesson(visitLesson({}, "c", "a", 1), "c", "a", true, 2)
    expect(parseProgress(JSON.stringify(p))).toEqual(p)
  })
})

describe("markLesson", () => {
  it("marks once, unmarks, and leaves other courses and the input alone", () => {
    const start = markLesson({}, "other", "x", true, 1)
    const once = markLesson(markLesson(start, "c", "a", true, 2), "c", "a", true, 3)
    expect(once.c!.done).toEqual(["a"])
    expect(markLesson(once, "c", "a", false, 4).c!.done).toEqual([])
    expect(once.other).toBe(start.other)
    expect(start).not.toHaveProperty("c")
  })
})

describe("resumeLesson", () => {
  it("starts at the first lesson for a new course", () => {
    expect(resumeLesson(lessons, undefined)?.id).toBe("a")
  })

  it("returns the last opened lesson while it's unfinished", () => {
    expect(resumeLesson(lessons, { done: [], last: "b", at: 1 })?.id).toBe("b")
  })

  it("moves past finished lessons, then back to ones that were skipped", () => {
    expect(resumeLesson(lessons, { done: ["b"], last: "b", at: 1 })?.id).toBe("c")
    expect(resumeLesson(lessons, { done: ["b", "c"], last: "c", at: 1 })?.id).toBe("a")
  })

  it("is null when everything is done", () => {
    expect(resumeLesson(lessons, { done: ["a", "b", "c"], last: "c", at: 1 })).toBeNull()
  })

  it("ignores lessons that no longer exist after a regenerate", () => {
    expect(resumeLesson(lessons, { done: ["old1", "old2", "old3"], last: "old3", at: 1 })?.id).toBe("a")
  })
})

it("recentCourses lists the newest first, up to the limit", () => {
  const p = visitLesson(visitLesson(visitLesson({}, "one", "a", 1), "two", "a", 3), "three", "a", 2)
  expect(recentCourses(p, 2)).toEqual(["two", "three"])
})

it("sendable drops what the API would refuse and keeps the rest", () => {
  const [course, a] = ["1".repeat(24), "a".repeat(24)]
  expect(sendable({ bad: { done: [], last: null, at: 1 }, [course]: { done: [a, "x"], last: "x", at: -5 } })).toEqual({ [course]: { done: [a], last: null, at: 0 } })
})
