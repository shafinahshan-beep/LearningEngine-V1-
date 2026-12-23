import { expect, it } from "vitest"

import { safeNext, withNext } from "./next"

it("goes only to pages of this site", () => {
  expect(safeNext("/courses/a/lessons/2?x=1")).toBe("/courses/a/lessons/2?x=1")
  for (const bad of [null, "", "courses", "//evil.test", "/\\evil.test", "/a\\b", "/\t/evil.test", "https://evil.test", "javascript:alert(1)"]) expect(safeNext(bad)).toBe("/")
})

it("doesn't return to the sign-in pages", () => {
  for (const loop of ["/signin", "/signup?next=%2F", "/forgot-password", "/reset-password#abc"]) expect(safeNext(loop)).toBe("/")
  expect(withNext("/signin", "/")).toBe("/signin")
  expect(withNext("/signup", "/account")).toBe("/signup?next=%2Faccount")
})
