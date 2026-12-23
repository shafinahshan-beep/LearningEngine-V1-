export type YouTubeSource = { type: "video" | "playlist"; id: string }

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/
const PLAYLIST_ID = /^[A-Za-z0-9_-]{10,64}$/
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
])

/**
 * Turns a pasted YouTube link into a video or playlist id. Anything that isn't a YouTube URL
 * returns null, so the service never fetches arbitrary addresses.
 *
 * A watch URL with both `v` and `list` is treated as the playlist (the user pasted a link while
 * watching a playlist), except for auto-generated mixes (`RD…`), which are treated as the video.
 */
export function parseYouTubeUrl(input: string): YouTubeSource | null {
  let url: URL
  try {
    url = new URL(input.trim())
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null
  const host = url.hostname.toLowerCase()
  if (!YOUTUBE_HOSTS.has(host)) return null

  const list = url.searchParams.get("list")
  const playlist = list && PLAYLIST_ID.test(list) && !list.startsWith("RD") ? list : null

  let videoId: string | null = null
  if (host === "youtu.be") {
    videoId = url.pathname.split("/")[1] ?? null
  } else {
    const [first, second] = url.pathname.split("/").filter(Boolean)
    if (first === "watch") videoId = url.searchParams.get("v")
    else if (first && ["shorts", "live", "embed", "v"].includes(first)) videoId = second ?? null
    else if (first === "playlist") return playlist ? { type: "playlist", id: playlist } : null
  }

  if (playlist) return { type: "playlist", id: playlist }
  if (videoId && VIDEO_ID.test(videoId)) return { type: "video", id: videoId }
  return null
}

export const watchUrl = (videoId: string) => `https://www.youtube.com/watch?v=${videoId}`
export const playlistUrl = (playlistId: string) => `https://www.youtube.com/playlist?list=${playlistId}`
