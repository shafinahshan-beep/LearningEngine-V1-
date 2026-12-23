/**
 * YouTube Data API v3 client for public metadata (API key only). Quota: videos.list,
 * playlists.list and playlistItems.list cost 1 unit per call; the default daily quota is 10,000.
 * A 150-video playlist costs about 7 units.
 */
import { parseChapters, type Chapter } from "../utils/chapters.js"
import { parseIsoDuration } from "../utils/time.js"
import type { YouTubeSource } from "../utils/youtubeUrl.js"

const API = "https://www.googleapis.com/youtube/v3"

export const SOURCE_LIMITS = { maxVideos: 150, maxTotalSeconds: 20 * 3600 }

export type SourceErrorCode =
  | "NOT_CONFIGURED"
  | "NOT_FOUND"
  | "EMPTY"
  | "TOO_LARGE"
  | "QUOTA_EXCEEDED"
  | "API_ERROR"

/** A problem with the submitted source or the YouTube API; `message` is safe to show an admin. */
export class SourceError extends Error {
  constructor(
    public readonly code: SourceErrorCode,
    message: string
  ) {
    super(message)
    this.name = "SourceError"
  }
}

export type VideoMeta = {
  youtubeId: string
  title: string
  description: string
  channelTitle: string
  thumbnailUrl: string
  durationSeconds: number
  chapters: Chapter[]
  /** Spoken language as the creator set it ("en", "en-US"), if they did. */
  audioLanguage: string | null
}

export type SourceMeta = {
  type: "video" | "playlist"
  youtubeId: string
  title: string
  description: string
  channelTitle: string
  thumbnailUrl: string
  /** Playable videos, in playlist order. */
  videos: VideoMeta[]
  totalSeconds: number
  /** Playlist entries left out (private, deleted, live or upcoming). */
  skipped: number
}

type Thumbnails = Partial<Record<"default" | "medium" | "high" | "standard" | "maxres", { url: string }>>
const bestThumbnail = (t: Thumbnails | undefined) =>
  t?.maxres?.url ?? t?.standard?.url ?? t?.high?.url ?? t?.medium?.url ?? t?.default?.url ?? ""

/** Custom playlist images come as signed links (i9.ytimg.com/...?sqp=...&rs=...) that stop working after a while. */
const isSigned = (url: string) => url.includes("?")

type ApiVideo = {
  id: string
  snippet: {
    title: string
    description: string
    channelTitle: string
    thumbnails?: Thumbnails
    liveBroadcastContent?: string
    defaultAudioLanguage?: string
    defaultLanguage?: string
  }
  contentDetails?: { duration?: string }
}

async function api<T>(apiKey: string, path: string, params: Record<string, string>): Promise<T> {
  if (!apiKey) throw new SourceError("NOT_CONFIGURED", "The YouTube API key is missing.")

  const url = new URL(`${API}/${path}`)
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v)
  url.searchParams.set("key", apiKey)

  const res = await fetch(url, { signal: AbortSignal.timeout(15_000) })
  if (res.ok) return (await res.json()) as T

  const body = (await res.json().catch(() => ({}))) as {
    error?: { message?: string; errors?: { reason?: string }[] }
  }
  const reason = body.error?.errors?.[0]?.reason ?? ""
  if (reason === "quotaExceeded" || reason === "dailyLimitExceeded") {
    throw new SourceError("QUOTA_EXCEEDED", "The YouTube API daily quota is used up. Try again tomorrow.")
  }
  if (reason === "playlistNotFound" || reason === "videoNotFound" || res.status === 404) {
    throw new SourceError("NOT_FOUND", "That video or playlist doesn't exist or isn't public.")
  }
  throw new SourceError("API_ERROR", `YouTube API error (${res.status}${reason ? `, ${reason}` : ""}).`)
}

function toVideoMeta(v: ApiVideo): VideoMeta {
  const durationSeconds = parseIsoDuration(v.contentDetails?.duration)
  return {
    youtubeId: v.id,
    title: v.snippet.title,
    description: v.snippet.description ?? "",
    channelTitle: v.snippet.channelTitle ?? "",
    thumbnailUrl: bestThumbnail(v.snippet.thumbnails),
    durationSeconds,
    chapters: parseChapters(v.snippet.description ?? "", durationSeconds),
    audioLanguage: v.snippet.defaultAudioLanguage ?? v.snippet.defaultLanguage ?? null,
  }
}

/** Metadata for the given ids, 50 per call, in the order given. Missing/private ids are left out. */
export async function fetchVideos(ids: string[], apiKey: string): Promise<VideoMeta[]> {
  const found = new Map<string, VideoMeta>()
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50)
    const res = await api<{ items: ApiVideo[] }>(apiKey, "videos", {
      part: "snippet,contentDetails",
      id: batch.join(","),
      maxResults: "50",
    })
    for (const v of res.items ?? []) {
      // Live streams and premieres have no fixed length yet.
      if (v.snippet.liveBroadcastContent && v.snippet.liveBroadcastContent !== "none") continue
      const meta = toVideoMeta(v)
      if (meta.durationSeconds > 0) found.set(v.id, meta)
    }
  }
  return ids.map((id) => found.get(id)).filter((v): v is VideoMeta => Boolean(v))
}

/** A playlist's video ids in order (stops early once past the video limit). */
async function playlistVideoIds(playlistId: string, apiKey: string): Promise<string[]> {
  const ids: string[] = []
  let pageToken: string | undefined
  do {
    const res = await api<{
      items: { contentDetails: { videoId: string } }[]
      nextPageToken?: string
    }>(apiKey, "playlistItems", {
      part: "contentDetails",
      playlistId,
      maxResults: "50",
      ...(pageToken ? { pageToken } : {}),
    })
    for (const item of res.items ?? []) ids.push(item.contentDetails.videoId)
    pageToken = res.nextPageToken
  } while (pageToken && ids.length <= SOURCE_LIMITS.maxVideos * 2)
  return [...new Set(ids)]
}

function enforceLimits(videos: VideoMeta[]) {
  if (!videos.length) throw new SourceError("EMPTY", "There are no playable videos in this source.")
  if (videos.length > SOURCE_LIMITS.maxVideos) {
    throw new SourceError(
      "TOO_LARGE",
      `This playlist has ${videos.length} videos; the limit is ${SOURCE_LIMITS.maxVideos}.`
    )
  }
  const total = videos.reduce((s, v) => s + v.durationSeconds, 0)
  if (total > SOURCE_LIMITS.maxTotalSeconds) {
    const hours = (total / 3600).toFixed(1)
    throw new SourceError(
      "TOO_LARGE",
      `This source is ${hours} hours long; the limit is ${SOURCE_LIMITS.maxTotalSeconds / 3600} hours.`
    )
  }
  return total
}

/** Everything needed to build a course from a parsed YouTube URL. */
export async function fetchSource(source: YouTubeSource, apiKey: string): Promise<SourceMeta> {
  if (source.type === "video") {
    const [video] = await fetchVideos([source.id], apiKey)
    if (!video) throw new SourceError("NOT_FOUND", "That video doesn't exist, isn't public, or is a live stream.")
    const totalSeconds = enforceLimits([video])
    return {
      type: "video",
      youtubeId: video.youtubeId,
      title: video.title,
      description: video.description,
      channelTitle: video.channelTitle,
      thumbnailUrl: video.thumbnailUrl,
      videos: [video],
      totalSeconds,
      skipped: 0,
    }
  }

  const res = await api<{
    items: { snippet: { title: string; description: string; channelTitle: string; thumbnails?: Thumbnails } }[]
  }>(apiKey, "playlists", { part: "snippet", id: source.id })
  const playlist = res.items?.[0]
  if (!playlist) throw new SourceError("NOT_FOUND", "That playlist doesn't exist or isn't public.")

  const playlistImage = bestThumbnail(playlist.snippet.thumbnails)
  const ids = await playlistVideoIds(source.id, apiKey)
  const videos = await fetchVideos(ids, apiKey)
  const totalSeconds = enforceLimits(videos)
  return {
    type: "playlist",
    youtubeId: source.id,
    title: playlist.snippet.title,
    description: playlist.snippet.description ?? "",
    channelTitle: playlist.snippet.channelTitle ?? "",
    thumbnailUrl: playlistImage && !isSigned(playlistImage) ? playlistImage : videos[0]!.thumbnailUrl,
    videos,
    totalSeconds,
    skipped: ids.length - videos.length,
  }
}
