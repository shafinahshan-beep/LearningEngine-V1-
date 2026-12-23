import type { GeneratorLogger } from "../logger.js"
import { chunksToLines } from "../utils/transcriptLines.js"
import { TranscriptProviderError, type TranscriptProvider } from "./types.js"

export { TranscriptProviderError } from "./types.js"
export type { TranscriptProvider } from "./types.js"

export type FetchedTranscript = { provider: string; language: string; kind: "manual" | "auto"; lines: string }

export type TranscriptOptions = {
  /** Tried in this order. */
  providers: TranscriptProvider[]
  /** Preferred caption language, e.g. "en". Without one, the provider picks the spoken language. */
  language?: string
  /** Longest wait for one provider before trying the next. */
  timeoutMs?: number
  logger?: GeneratorLogger
}

/** Rejects if the promise hasn't settled in time (some clients have no timeout of their own). */
function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error(message)), ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

/**
 * Tries each provider in order.
 *  - a transcript → returned
 *  - null (the video has no captions) → the next provider is still tried; null if none has one
 *  - every provider failed (errors only) → throws, so the caller can retry later
 */
export async function fetchTranscript(videoId: string, opts: TranscriptOptions): Promise<FetchedTranscript | null> {
  const timeoutMs = opts.timeoutMs ?? 60_000
  const errors: string[] = []
  let anyAnswered = false
  for (const provider of opts.providers) {
    try {
      const result = await withTimeout(provider.fetch(videoId, opts.language), timeoutMs, `${provider.name} took longer than ${timeoutMs / 1000}s`)
      if (!result) {
        anyAnswered = true
        continue
      }
      const lines = chunksToLines(result.chunks)
      if (!lines) {
        anyAnswered = true
        continue
      }
      return { provider: provider.name, language: result.language, kind: result.kind, lines }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      opts.logger?.warn({ videoId, provider: provider.name, err: message }, "Transcript provider failed")
      errors.push(message.startsWith(`${provider.name}:`) ? message : `${provider.name}: ${message}`)
    }
  }
  if (anyAnswered) return null
  throw new TranscriptProviderError("", errors.join("; ") || "no transcript providers are configured")
}
