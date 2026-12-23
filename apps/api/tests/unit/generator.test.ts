import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import type { LlmModel } from "@learning-engine/course-generator"

/** The settings are parsed when the module loads, so each test loads it again with its own environment. */
const load = (settings: Record<string, string>) => {
  for (const [k, v] of Object.entries(settings)) vi.stubEnv(k, v)
  vi.resetModules()
  return import("../../src/generator.js")
}

type Call = { url: URL; headers: Headers; body: Record<string, any> }
let calls: Call[]
function reply(body: unknown) {
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    calls.push({ url: new URL(input), headers: new Headers(init.headers), body: init.body ? JSON.parse(String(init.body)) : {} })
    return new Response(JSON.stringify(body))
  })
}

const details = { title: "Course", description: "", overview: "", targetAudience: "", level: "beginner", prerequisites: [], learningObjectives: [] }
const course = { sourceTitle: "Video", sourceDescription: "", modules: [] }
const video = (minutes: number) => ({ youtubeId: "aaaaaaaaaaa", title: "Video", durationSeconds: minutes * 60, chapters: [] })

beforeEach(() => { calls = [] })
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("the generator's settings come from the environment", () => {
  it("asks the configured Ollama model", async () => {
    const { writeCourseDetails } = await load({ LLM_MODELS: "ollama:some:7b", OLLAMA_BASE_URL: "http://ollama.test:1", OLLAMA_NUM_CTX: "4096" })
    reply({ message: { content: JSON.stringify(details) } })
    expect(await writeCourseDetails(course)).toEqual({ details, model: "ollama:some:7b" })
    expect(calls[0]!.url.href).toBe("http://ollama.test:1/api/chat")
    expect(calls[0]!.body).toMatchObject({ model: "some:7b", options: { num_ctx: 4096 } })
  })

  it("asks the configured OpenAI-compatible model, with its key", async () => {
    const { writeCourseDetails } = await load({ LLM_MODELS: "openai:gpt-x", OPENAI_BASE_URL: "https://ai.test/v1", OPENAI_API_KEY: "ai-key" })
    reply({ choices: [{ message: { content: JSON.stringify(details) } }] })
    expect(await writeCourseDetails(course)).toEqual({ details, model: "openai:gpt-x" })
    expect(calls[0]!.url.href).toBe("https://ai.test/v1/chat/completions")
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer ai-key")
  })

  it("uses the configured model for every step", async () => {
    const g = await load({ LLM_MODELS: "ollama:some:7b" })
    const lines = "[00:00:00] hello"
    const lessons = Array.from({ length: 6 }, (_, i) => ({ videoId: "aaaaaaaaaaa", startSeconds: i * 600, endSeconds: (i + 1) * 600, title: "L", summary: "", sourceQuality: "transcript" as const }))
    const steps: Record<string, () => Promise<unknown>> = {
      lesson_plan: () => g.planVideo(video(10), lines, { courseTitle: "C" }),
      course_modules: () => g.planModules(lessons, { courseTitle: "C", videoTitles: new Map() }),
      lesson_notes: () => g.writeLesson({ courseTitle: "C", plannedTitle: "L", startSeconds: 0, endSeconds: 600, lines }),
      lesson_quiz: () => g.writeQuiz({ courseTitle: "C", lessonTitle: "L", startSeconds: 0, lines }),
      course_details: () => g.writeCourseDetails(course),
    }
    for (const [name, run] of Object.entries(steps)) {
      calls = []
      reply({ message: { content: "not an answer" } })
      await run().catch(() => {})
      expect(calls[0]?.body.model, name).toBe("some:7b")
    }
  })

  it("plans as many parts of a video at once as LLM_CONCURRENCY allows", async () => {
    const { planVideo } = await load({ LLM_CONCURRENCY: "3" })
    let running = 0
    let most = 0
    const model: LlmModel = {
      id: "slow",
      chat: async () => {
        most = Math.max(most, ++running)
        await new Promise((r) => setTimeout(r, 10))
        running--
        return { text: JSON.stringify({ lessons: [{ title: "L", summary: "", start: "00:00:00", firstWords: "" }] }) }
      },
    }
    await planVideo(video(180), "[00:00:00] hello", { courseTitle: "C", models: [model] })
    expect(most).toBe(3)
  })

  it("rejects a model or transcript provider it doesn't know", async () => {
    const { configuredModels, configuredProviders } = await load({})
    expect(() => configuredModels(["gpt-x"])).toThrow(/must start with "ollama:" or "openai:"/)
    expect(() => configuredProviders(["vimeo"])).toThrow(/Known: youtube, supadata/)
  })

  it("reads captions from the configured provider, with its key and the preferred language", async () => {
    const { fetchTranscript } = await load({ TRANSCRIPT_PROVIDERS: "supadata", SUPADATA_API_KEY: "supa-key", TRANSCRIPT_LANGUAGE: "de" })
    reply({ lang: "de", content: [{ text: "hallo", offset: 0 }] })
    expect(await fetchTranscript("aaaaaaaaaaa")).toMatchObject({ provider: "supadata", language: "de", lines: "[00:00:00] hallo" })
    expect(calls[0]!.headers.get("x-api-key")).toBe("supa-key")
    expect(calls[0]!.url.searchParams.get("lang")).toBe("de")
  })

  it("gives up on a slow caption provider after the configured time", async () => {
    const { fetchTranscript } = await load({ TRANSCRIPT_TIMEOUT_MS: "5000" })
    vi.useFakeTimers()
    const result = fetchTranscript("aaaaaaaaaaa", [{ name: "slow", fetch: () => new Promise(() => {}) }]).catch((e: Error) => e.message)
    await vi.advanceTimersByTimeAsync(5_000)
    vi.useRealTimers()
    expect(await result).toMatch(/slow took longer than 5s/)
  })

  it("sends the YouTube key, and says so when it isn't set", async () => {
    const withKey = await load({ YOUTUBE_API_KEY: "yt-key" })
    reply({ items: [] })
    await expect(withKey.fetchSource({ type: "video", id: "aaaaaaaaaaa" })).rejects.toMatchObject({ code: "NOT_FOUND" })
    expect(calls[0]!.url.searchParams.get("key")).toBe("yt-key")

    const without = await load({ YOUTUBE_API_KEY: "" })
    await expect(without.fetchSource({ type: "video", id: "aaaaaaaaaaa" })).rejects.toThrow("YOUTUBE_API_KEY is not set on the server.")
    expect(calls).toHaveLength(1)
  })
})
