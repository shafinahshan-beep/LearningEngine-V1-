import { chunksToLines } from "@learning-engine/course-generator"

import { env } from "../../config/env.js"
import { logger } from "../../utils/logger.js"
import { supadata } from "./supadata.js"
import { TranscriptProviderError, type TranscriptProvider } from "./types.js"
import { youtubeCaptions } from "./youtubeCaptions.js"

export { TranscriptProviderError } from "./types.js"
export type { TranscriptProvider } from "./types.js"

const REGISTRY: Record<string, TranscriptProvider> = { youtube: youtubeCaptions, supadata }

export function configuredProviders(names: string[] = env.TRANSCRIPT_PROVIDERS): TranscriptProvider[] {
  return names.map((n) => {
    const p = REGISTRY[n]
    if (!p) throw new Error(`Unknown transcript provider "${n}". Known: ${Object.keys(REGISTRY).join(", ")}`)
    return p
  })
}

export type FetchedTranscript = { provider: string; language: string; kind: "manual" | "auto"; lines: string }

/**
 * Tries each configured provider in order.
 *  - a transcript → returned
 *  - null (the video has no captions) → the next provider is still tried; null if none has one
 *  - every provider failed (errors only) → throws, so the caller can retry later
 */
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

export async function fetchTranscript(
  videoId: string,
  providers: TranscriptProvider[] = configuredProviders(),
  preferredLanguage = env.TRANSCRIPT_LANGUAGE
): Promise<FetchedTranscript | null> {
  const errors: string[] = []
  let anyAnswered = false
  for (const provider of providers) {
    try {
      const result = await withTimeout(provider.fetch(videoId, preferredLanguage), env.TRANSCRIPT_TIMEOUT_MS, `${provider.name} took longer than ${env.TRANSCRIPT_TIMEOUT_MS / 1000}s`)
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
      logger.warn({ videoId, provider: provider.name, err: message }, "Transcript provider failed")
      errors.push(message.startsWith(`${provider.name}:`) ? message : `${provider.name}: ${message}`)
    }
  }
  if (anyAnswered) return null
  throw new TranscriptProviderError("", errors.join("; ") || "no transcript providers are configured")
}
