import type { CaptionChunk } from "@learning-engine/course-generator"

export type TranscriptResult = {
  language: string
  /** "manual": captions written by the creator; "auto": YouTube's speech recognition. */
  kind: "manual" | "auto"
  chunks: CaptionChunk[]
}

/**
 * Where transcripts come from. Return null when the video has no captions; throw when the
 * provider itself failed (network, blocked, out of quota) so the next provider can be tried.
 */
export interface TranscriptProvider {
  readonly name: string
  fetch(videoId: string, preferredLanguage?: string): Promise<TranscriptResult | null>
}

export class TranscriptProviderError extends Error {
  /** `provider` empty: the message already says which providers failed. */
  constructor(provider: string, message: string) {
    super(provider ? `${provider}: ${message}` : message)
    this.name = "TranscriptProviderError"
  }
}
