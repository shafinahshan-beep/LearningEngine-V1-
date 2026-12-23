import { normalizeManualTranscript } from "@learning-engine/course-generator"

import { Video, type VideoDoc } from "../models/index.js"
import { env } from "../config/env.js"
import { fetchTranscript, type TranscriptProvider } from "../providers/transcript/index.js"
import type { VideoMeta } from "../providers/youtube/youtubeApi.js"
import { HttpError } from "../utils/httpError.js"

/** Saves (or refreshes) metadata for these videos. Transcripts are left untouched. */
export async function upsertVideos(metas: VideoMeta[]) {
  if (!metas.length) return
  await Video.bulkWrite(
    metas.map((m) => ({
      updateOne: {
        filter: { youtubeId: m.youtubeId },
        update: {
          $set: {
            title: m.title,
            description: m.description,
            channelTitle: m.channelTitle,
            thumbnailUrl: m.thumbnailUrl,
            durationSeconds: m.durationSeconds,
            chapters: m.chapters,
            audioLanguage: m.audioLanguage,
            fetchedAt: new Date(),
          },
          $setOnInsert: { "transcript.status": "pending" },
        },
        upsert: true,
      },
    }))
  )
}

export type TranscriptState = {
  status: "available" | "unavailable" | "manual"
  cached: boolean
  language: string | null
  lineCount: number
}

const countLines = (lines: string) => (lines ? lines.split("\n").length : 0)

/**
 * Makes sure a video has a transcript in the cache, fetching it only if needed.
 * "unavailable" is cached too (the video has no captions), unless `force` asks to look again.
 * Throws if every provider failed, so the pipeline step can be retried.
 */
export async function ensureTranscript(
  youtubeId: string,
  opts: { force?: boolean; providers?: TranscriptProvider[] } = {}
): Promise<TranscriptState> {
  const video = await Video.findOne({ youtubeId }).select("+transcript.lines")
  if (!video) throw new Error(`Video ${youtubeId} is not in the cache`)
  const t = video.transcript!

  if ((t.status === "available" || t.status === "manual") && t.lines && !opts.force) {
    return { status: t.status, cached: true, language: t.language ?? null, lineCount: countLines(t.lines) }
  }
  if (t.status === "unavailable" && !opts.force) {
    return { status: "unavailable", cached: true, language: null, lineCount: 0 }
  }

  let fetched
  try {
    fetched = await fetchTranscript(youtubeId, opts.providers, env.TRANSCRIPT_LANGUAGE ?? video.audioLanguage ?? undefined)
  } catch (err) {
    await Video.updateOne(
      { youtubeId },
      { $set: { "transcript.error": err instanceof Error ? err.message : String(err) } }
    )
    throw err
  }

  const now = new Date()
  if (!fetched) {
    await Video.updateOne(
      { youtubeId },
      {
        $set: {
          "transcript.status": "unavailable",
          "transcript.lines": "",
          "transcript.error": null,
          "transcript.updatedAt": now,
        },
      }
    )
    return { status: "unavailable", cached: false, language: null, lineCount: 0 }
  }

  await Video.updateOne(
    { youtubeId },
    {
      $set: {
        "transcript.status": "available",
        "transcript.lines": fetched.lines,
        "transcript.language": fetched.language,
        "transcript.kind": fetched.kind,
        "transcript.provider": fetched.provider,
        "transcript.error": null,
        "transcript.updatedAt": now,
      },
    }
  )
  return { status: "available", cached: false, language: fetched.language, lineCount: countLines(fetched.lines) }
}

/** Stores a transcript an admin pasted or uploaded (SRT, VTT or "[HH:MM:SS] text" lines). */
export async function setManualTranscript(youtubeId: string, content: string, language?: string) {
  const lines = normalizeManualTranscript(content)
  if (!lines) {
    throw HttpError.badRequest(
      "No timestamped lines found. Upload an .srt or .vtt file, or paste lines like \"[00:01:05] text\"."
    )
  }
  const video = await Video.findOneAndUpdate(
    { youtubeId },
    {
      $set: {
        "transcript.status": "manual",
        "transcript.lines": lines,
        "transcript.language": language ?? null,
        "transcript.kind": "manual",
        "transcript.provider": "upload",
        "transcript.error": null,
        "transcript.updatedAt": new Date(),
      },
    },
    { returnDocument: "after" }
  )
  if (!video) throw HttpError.notFound("That video isn't part of any course yet")
  return { youtubeId, status: "manual" as const, language: language ?? null, lineCount: countLines(lines) }
}

/** The cached transcript lines, or "" if there are none. */
export async function getTranscriptLines(youtubeId: string): Promise<string> {
  const video = await Video.findOne({ youtubeId }).select("+transcript.lines").lean<VideoDoc>()
  return video?.transcript?.lines ?? ""
}
