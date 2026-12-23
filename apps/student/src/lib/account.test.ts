import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

import type { Progress } from "./progress"

const KEY = "learning-engine-progress"
const id = (n: number) => String(n).repeat(24)
const [COURSE, A, B] = [id(1), id(2), id(3)]
const SAM = { id: id(9), name: "Sam", email: "sam@test.dev", unconfirmed: false }

/** A stand-in for the student API: one account, and switches to make it fail. */
function server() {
  const s = { signedIn: false, progress: {} as Progress, fail: 0, merges: 0, calls: [] as string[] }
  const reply = (status: number, data: unknown) => new Response(JSON.stringify(status < 400 ? { success: true, data } : { success: false, error: { code: "X", message: "no" } }), { status })
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const path = url.replace("/api/v1/student", "")
    const body = init.body ? JSON.parse(init.body as string) : undefined
    s.calls.push(`${init.method} ${path}`)
    await Promise.resolve()
    if (path === "/me") return reply(200, s.signedIn ? SAM : null)
    if (path === "/signin") return (s.signedIn = true), reply(200, SAM)
    if (path === "/signout") return (s.signedIn = false), reply(200, null)
    if (!s.signedIn) return reply(401, null)
    if (s.fail) return reply(s.fail, null)
    if (path === "/progress/merge") {
      s.merges++
      s.progress = { ...s.progress, ...body }
    }
    if (init.method === "PATCH") {
      const c = (s.progress[COURSE] ??= { done: [], last: null, at: 1 })
      if (body.done === undefined) c.last = body.lessonId
      else c.done = [...c.done.filter((d) => d !== body.lessonId), ...(body.done ? [body.lessonId] : [])]
      return reply(200, null)
    }
    return reply(200, s.progress)
  })
  return s
}

let store: Map<string, string>
const local = () => JSON.parse(store.get(KEY) ?? "{}") as Progress

beforeEach(() => {
  vi.resetModules()
  store = new Map()
  vi.stubGlobal("window", { addEventListener: () => {} })
  vi.stubGlobal("BroadcastChannel", undefined)
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => store.set(k, v), removeItem: (k: string) => store.delete(k) })
})
afterEach(() => vi.unstubAllGlobals())

const shown = async () => {
  const { queryClient } = await import("./account")
  return queryClient.getQueryData<Progress>(["progress", SAM.id])
}

describe("saving progress", () => {
  it("stays in the browser when signed out", async () => {
    const s = server()
    const { setDone, visit } = await import("./account")
    await setDone(COURSE, A, true)
    await visit(COURSE, B)
    expect(local()[COURSE]).toMatchObject({ done: [A], last: B })
    expect(s.calls).toEqual(["GET /me"])
  })

  it("moves to the account once on sign-in, then leaves the browser", async () => {
    const s = server()
    const { queryClient, setDone, signIn } = await import("./account")
    await setDone(COURSE, A, true)
    await signIn(SAM.email, "x")
    expect(s.progress[COURSE]!.done).toEqual([A])
    expect(store.has(KEY)).toBe(false)

    // Un-finished later: loading again must not bring it back.
    await setDone(COURSE, A, false)
    await queryClient.refetchQueries({ queryKey: ["progress"] })
    expect(s.merges).toBe(1)
    expect((await shown())![COURSE]!.done).toEqual([])
    expect(store.has(KEY)).toBe(false)
  })

  it("keeps the browser's copy if handing it over fails, and still signs in", async () => {
    const s = server()
    const { queryClient, setDone, signIn } = await import("./account")
    await setDone(COURSE, A, true)
    s.fail = 400
    await signIn(SAM.email, "x")
    expect(queryClient.getQueryData(["me"])).toEqual(SAM)
    expect(local()[COURSE]!.done).toEqual([A])

    s.fail = 0
    await setDone(COURSE, B, true)
    expect(s.progress[COURSE]!.done.sort()).toEqual([A, B])
    expect(store.has(KEY)).toBe(false)
  })

  it("sends quick clicks in order", async () => {
    const s = server()
    const { setDone, signIn } = await import("./account")
    await signIn(SAM.email, "x")
    await Promise.all([setDone(COURSE, A, true), setDone(COURSE, A, false), setDone(COURSE, A, true), setDone(COURSE, B, true)])
    expect(s.progress[COURSE]!.done).toEqual([A, B])
    expect((await shown())![COURSE]!.done).toEqual([A, B])
  })

  it("undoes a change the server refused", async () => {
    const s = server()
    const { setDone, signIn } = await import("./account")
    await signIn(SAM.email, "x")
    s.fail = 400
    await setDone(COURSE, A, true)
    expect((await shown())![COURSE]!.done).toEqual([])
  })

  it("falls back to the browser when the session has ended", async () => {
    const s = server()
    const { queryClient, setDone, signIn } = await import("./account")
    await signIn(SAM.email, "x")
    s.signedIn = false
    await setDone(COURSE, A, true)
    expect(queryClient.getQueryData(["me"])).toBeNull()
    expect(local()[COURSE]!.done).toEqual([A])
  })

  it("sends what is waiting before signing out, then forgets the account", async () => {
    const s = server()
    const { endSession, leave, setDone, signIn } = await import("./account")
    await signIn(SAM.email, "x")
    const saving = setDone(COURSE, A, true)
    await new Promise((r) => setTimeout(r))
    await endSession()
    leave()
    await saving
    expect(s.progress[COURSE]!.done).toEqual([A])
    expect(await shown()).toBeUndefined()
    expect(store.has(KEY)).toBe(false)
  })
})
