/**
 * Optional paid fallback: Supadata (https://supadata.ai). Set SUPADATA_API_KEY and add "supadata"
 * to TRANSCRIPT_PROVIDERS. Uses mode=native (only captions the video already has), which is
 * the cheapest mode and never generates a transcript with AI.
 */
import { env } from "../../config/env.js"
import { TranscriptProviderError, type TranscriptProvider } from "./types.js"

const API = "https://api.supadata.ai/v1"
type Chunk = { text: string; offset: number }
type Body = { content?: Chunk[] | string; lang?: string; jobId?: string; status?: string; error?: unknown }

async function call(path: string): Promise<{ status: number; body: Body }> {
  const res = await fetch(`${API}${path}`, {
    headers: { "x-api-key": env.SUPADATA_API_KEY ?? "" },
    signal: AbortSignal.timeout(30_000),
  })
  return { status: res.status, body: (await res.json().catch(() => ({}))) as Body }
}

export const supadata: TranscriptProvider = {
  name: "supadata",
  async fetch(videoId, preferredLanguage) {
    if (!env.SUPADATA_API_KEY) throw new TranscriptProviderError("supadata", "SUPADATA_API_KEY is not set")
    const params = new URLSearchParams({ url: `https://www.youtube.com/watch?v=${videoId}`, mode: "native", text: "false" })
    if (preferredLanguage) params.set("lang", preferredLanguage)

    let { status, body } = await call(`/transcript?${params}`)
    // Long videos are processed as a job: poll it for up to ~2 minutes.
    for (let i = 0; body.jobId && status === 202 && i < 40; i++) {
      await new Promise((r) => setTimeout(r, 3000))
      ;({ status, body } = await call(`/transcript/${body.jobId}`))
      if (body.status === "queued" || body.status === "active") status = 202
    }
    if (status === 404 || status === 206) return null // no captions for this video
    if (status >= 400 || body.status === "failed") throw new TranscriptProviderError("supadata", `HTTP ${status}`)
    if (!Array.isArray(body.content)) throw new TranscriptProviderError("supadata", "no timestamped content")
    return {
      language: body.lang ?? preferredLanguage ?? "unknown",
      kind: "manual",
      chunks: body.content.map((c) => ({ text: c.text, offsetMs: c.offset })),
    }
  },
}
