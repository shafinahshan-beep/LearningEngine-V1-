/**
 * Free: reads the captions a video already has, through YouTube's internal player API
 * (youtubei.js). No API key. YouTube changes this API from time to time, so this provider can
 * break without warning; configure a second provider in TRANSCRIPT_PROVIDERS as a fallback.
 *
 * The web client is refused without a proof-of-origin token, so the Android and iOS clients
 * are used instead (tested Dec 2026).
 */
import { Innertube } from "youtubei.js"

import { TranscriptProviderError, type TranscriptProvider, type TranscriptResult } from "./types.js"

const CLIENTS = ["ANDROID", "IOS"] as const

type Track = { base_url: string; language_code: string; kind?: string }
type Json3 = { events?: { tStartMs?: number; segs?: { utf8?: string }[] }[] }

let session: Promise<Innertube> | null = null
const getSession = () =>
  (session ??= Innertube.create({ retrieve_player: false, generate_session_locally: true }).catch((e) => {
    session = null
    throw e
  }))

/**
 * Which caption track to use. The language we want comes from, in order: the caller (the
 * configured language, or the video's audio language from the Data API), the track YouTube
 * itself shows by default, or the auto-generated track (always in the spoken language).
 * Within that language, creator captions beat auto-generated ones.
 */
export function pickTrack(tracks: Track[], preferredLanguage?: string, defaultIndex?: number): Track | undefined {
  const lang = (t: Track) => t.language_code.toLowerCase().split("-")[0]
  const manual = tracks.filter((t) => t.kind !== "asr")
  const auto = tracks.find((t) => t.kind === "asr")
  const youtubeDefault = defaultIndex !== undefined && defaultIndex >= 0 ? tracks[defaultIndex] : undefined
  const want =
    preferredLanguage?.toLowerCase().split("-")[0] ??
    (youtubeDefault ? lang(youtubeDefault) : undefined) ??
    (auto ? lang(auto) : undefined)
  return (
    (want && manual.find((t) => lang(t) === want)) ||
    (want && auto && lang(auto) === want ? auto : undefined) ||
    youtubeDefault ||
    auto ||
    manual[0]
  )
}

type Captions = {
  caption_tracks?: Track[]
  audio_tracks?: { default_caption_track_index?: number }[]
  default_audio_track_index?: number
}

/** The caption track YouTube shows by default for the default audio track. */
function defaultTrackIndex(captions: Captions | undefined): number | undefined {
  const audio = captions?.audio_tracks?.[captions.default_audio_track_index ?? 0]
  return audio?.default_caption_track_index
}

export function json3ToChunks(body: Json3) {
  return (body.events ?? [])
    .filter((e) => e.segs && e.tStartMs !== undefined)
    .map((e) => ({ offsetMs: e.tStartMs!, text: e.segs!.map((s) => s.utf8 ?? "").join("") }))
    .filter((c) => c.text.trim())
}

export const youtubeCaptions: TranscriptProvider = {
  name: "youtube",
  async fetch(videoId, preferredLanguage): Promise<TranscriptResult | null> {
    const yt = await getSession()
    let lastError: unknown
    for (const client of CLIENTS) {
      try {
        const info = await yt.getBasicInfo(videoId, { client })
        if (info.playability_status?.status !== "OK" && !info.captions) {
          lastError = new Error(`${client} client: ${info.playability_status?.status ?? "unplayable"}`)
          continue
        }
        const captions = info.captions as unknown as Captions | undefined
        const tracks = captions?.caption_tracks ?? []
        const track = pickTrack(tracks, preferredLanguage, defaultTrackIndex(captions))
        if (!track) return null // playable, but no captions at all

        const url = new URL(track.base_url)
        url.searchParams.set("fmt", "json3")
        const res = await fetch(url, { signal: AbortSignal.timeout(20_000) })
        if (!res.ok) throw new Error(`captions HTTP ${res.status}`)
        const chunks = json3ToChunks((await res.json()) as Json3)
        if (!chunks.length) throw new Error("captions file was empty")
        return { language: track.language_code, kind: track.kind === "asr" ? "auto" : "manual", chunks }
      } catch (err) {
        lastError = err
      }
    }
    throw new TranscriptProviderError("youtube", lastError instanceof Error ? lastError.message : String(lastError))
  },
}
