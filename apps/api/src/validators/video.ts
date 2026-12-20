import { z } from "zod"

export const youtubeIdParams = z.object({
  youtubeId: z.string().regex(/^[A-Za-z0-9_-]{11}$/, "Not a YouTube video id"),
})

/** A pasted transcript or the text of an uploaded .srt / .vtt file. */
export const manualTranscriptBody = z.object({
  content: z.string().min(1).max(8_000_000),
  language: z.string().min(2).max(20).optional(),
})
