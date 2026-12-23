import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { z } from "zod"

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
const question = { system: "s", user: "u", schema: z.object({ n: z.number() }), schemaName: "x" }

beforeEach(() => { calls = [] })
afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
})

describe("the generator's settings come from the environment", () => {
  it("asks the configured Ollama model", async () => {
    const { generateJson } = await load({ LLM_MODELS: "ollama:some:7b", OLLAMA_BASE_URL: "http://ollama.test:1", OLLAMA_NUM_CTX: "4096" })
    reply({ message: { content: '{"n":1}' } })
    expect(await generateJson(question)).toEqual({ value: { n: 1 }, model: "ollama:some:7b" })
    expect(calls[0]!.url.href).toBe("http://ollama.test:1/api/chat")
    expect(calls[0]!.body).toMatchObject({ model: "some:7b", options: { num_ctx: 4096 } })
  })

  it("asks the configured OpenAI-compatible model, with its key", async () => {
    const { generateJson } = await load({ LLM_MODELS: "openai:gpt-x", OPENAI_BASE_URL: "https://ai.test/v1", OPENAI_API_KEY: "ai-key" })
    reply({ choices: [{ message: { content: '{"n":2}' } }] })
    expect(await generateJson(question)).toEqual({ value: { n: 2 }, model: "openai:gpt-x" })
    expect(calls[0]!.url.href).toBe("https://ai.test/v1/chat/completions")
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer ai-key")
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
