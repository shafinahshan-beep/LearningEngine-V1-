import request from "supertest"
import { describe, expect, it, vi } from "vitest"

import { createApp } from "../src/app.js"
import { Video } from "../src/models/index.js"
import { fetchTranscript, type TranscriptProvider } from "../src/providers/transcript/index.js"
import type { VideoMeta } from "../src/providers/youtube/youtubeApi.js"
import { ensureTranscript, getTranscriptLines, upsertVideos } from "../src/services/video.service.js"
import { ADMIN, createAdmin, useTestDb } from "./helpers.js"

const meta = (youtubeId: string): VideoMeta => ({
  youtubeId,
  title: `Video ${youtubeId}`,
  description: "",
  channelTitle: "Chan",
  thumbnailUrl: "",
  durationSeconds: 600,
  chapters: [],
  audioLanguage: "en",
})

const provider = (name: string, impl: TranscriptProvider["fetch"]) => ({ name, fetch: vi.fn(impl) })
const captions = { language: "en", kind: "manual" as const, chunks: [{ text: "hello", offsetMs: 1000 }, { text: "world", offsetMs: 65_000 }] }

describe("fetchTranscript", () => {
  it("falls back to the next provider when one fails", async () => {
    const broken = provider("a", async () => { throw new Error("blocked") })
    const good = provider("b", async () => captions)
    const result = await fetchTranscript("aaaaaaaaaaa", [broken, good])
    expect(result).toEqual({ provider: "b", language: "en", kind: "manual", lines: "[00:00:01] hello\n[00:01:05] world" })
  })

  it("returns null when providers answer that there are no captions", async () => {
    const none = provider("a", async () => null)
    const broken = provider("b", async () => { throw new Error("down") })
    expect(await fetchTranscript("aaaaaaaaaaa", [none, broken])).toBeNull()
  })

  it("throws when every provider failed", async () => {
    const broken = provider("a", async () => { throw new Error("down") })
    await expect(fetchTranscript("aaaaaaaaaaa", [broken])).rejects.toThrow(/down/)
  })
})

describe("video cache", () => {
  useTestDb()

  it("upserts metadata without touching an existing transcript", async () => {
    await upsertVideos([meta("aaaaaaaaaaa")])
    await Video.updateOne({ youtubeId: "aaaaaaaaaaa" }, { $set: { "transcript.status": "manual", "transcript.lines": "[00:00:00] x" } })
    await upsertVideos([{ ...meta("aaaaaaaaaaa"), title: "Renamed" }])

    const v = await Video.findOne({ youtubeId: "aaaaaaaaaaa" }).select("+transcript.lines")
    expect(v?.title).toBe("Renamed")
    expect(v?.transcript?.status).toBe("manual")
    expect(v?.transcript?.lines).toBe("[00:00:00] x")
  })

  it("fetches a transcript once and serves it from the cache after", async () => {
    await upsertVideos([meta("aaaaaaaaaaa")])
    const p = provider("fake", async () => captions)

    expect(await ensureTranscript("aaaaaaaaaaa", { providers: [p] })).toMatchObject({ status: "available", cached: false, lineCount: 2 })
    expect(await ensureTranscript("aaaaaaaaaaa", { providers: [p] })).toMatchObject({ status: "available", cached: true })
    expect(p.fetch).toHaveBeenCalledTimes(1)
    expect(await getTranscriptLines("aaaaaaaaaaa")).toBe("[00:00:01] hello\n[00:01:05] world")
  })

  it("asks providers for the video's spoken language", async () => {
    await upsertVideos([{ ...meta("aaaaaaaaaaa"), audioLanguage: "es" }])
    const p = provider("fake", async () => captions)
    await ensureTranscript("aaaaaaaaaaa", { providers: [p] })
    expect(p.fetch).toHaveBeenCalledWith("aaaaaaaaaaa", "es")
  })

  it("caches 'unavailable' but looks again when forced", async () => {
    await upsertVideos([meta("aaaaaaaaaaa")])
    const none = provider("fake", async () => null)
    expect(await ensureTranscript("aaaaaaaaaaa", { providers: [none] })).toMatchObject({ status: "unavailable" })
    await ensureTranscript("aaaaaaaaaaa", { providers: [none] })
    expect(none.fetch).toHaveBeenCalledTimes(1)

    const now = provider("fake", async () => captions)
    expect(await ensureTranscript("aaaaaaaaaaa", { providers: [now], force: true })).toMatchObject({ status: "available" })
  })

  it("records the error and rethrows when providers fail, so the step can retry", async () => {
    await upsertVideos([meta("aaaaaaaaaaa")])
    const broken = provider("fake", async () => { throw new Error("blocked by YouTube") })
    await expect(ensureTranscript("aaaaaaaaaaa", { providers: [broken] })).rejects.toThrow()
    const v = await Video.findOne({ youtubeId: "aaaaaaaaaaa" })
    expect(v?.transcript?.status).toBe("pending")
    expect(v?.transcript?.error).toMatch(/blocked by YouTube/)
  })
})

describe("POST /api/v1/admin/videos/:youtubeId/transcript", () => {
  useTestDb()
  const app = createApp()
  const url = "/api/v1/admin/videos/aaaaaaaaaaa/transcript"

  async function token() {
    await createAdmin()
    return (await request(app).post("/api/v1/auth/login").send(ADMIN)).body.data.token as string
  }

  it("stores an uploaded SRT as the video's transcript", async () => {
    await upsertVideos([meta("aaaaaaaaaaa")])
    const srt = "1\n00:00:01,000 --> 00:00:02,000\nhello\n\n2\n00:01:05,000 --> 00:01:06,000\nworld\n"
    const res = await request(app).post(url).set("Authorization", `Bearer ${await token()}`).send({ content: srt, language: "en" })

    expect(res.status).toBe(200)
    expect(res.body.data).toEqual({ youtubeId: "aaaaaaaaaaa", status: "manual", language: "en", lineCount: 2 })
    expect(await getTranscriptLines("aaaaaaaaaaa")).toBe("[00:00:01] hello\n[00:01:05] world")
  })

  it("accepts bodies over the global 1 MB limit", async () => {
    await upsertVideos([meta("aaaaaaaaaaa")])
    const content = Array.from({ length: 40_000 }, (_, i) => `[00:${String(Math.floor(i / 60) % 60).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}] ${"word ".repeat(8)}`).join("\n")
    expect(content.length).toBeGreaterThan(1_500_000)
    const res = await request(app).post(url).set("Authorization", `Bearer ${await token()}`).send({ content })
    expect(res.status).toBe(200)
  })

  it("rejects text with no timestamps", async () => {
    await upsertVideos([meta("aaaaaaaaaaa")])
    const res = await request(app).post(url).set("Authorization", `Bearer ${await token()}`).send({ content: "no times here" })
    expect(res.status).toBe(400)
  })

  it("returns 404 for a video that isn't cached", async () => {
    const res = await request(app).post(url).set("Authorization", `Bearer ${await token()}`).send({ content: "[00:00:01] a" })
    expect(res.status).toBe(404)
  })

  it("rejects an invalid video id", async () => {
    const res = await request(app)
      .post("/api/v1/admin/videos/bad/transcript")
      .set("Authorization", `Bearer ${await token()}`)
      .send({ content: "[00:00:01] a" })
    expect(res.status).toBe(400)
  })

  it("requires an admin token", async () => {
    const res = await request(app).post(url).send({ content: "[00:00:01] a" })
    expect(res.status).toBe(401)
  })
})
