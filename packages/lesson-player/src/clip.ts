/** The part of a YouTube video that one lesson shows, in seconds of the full video. */
export type Clip = { videoId: string; startSeconds: number; endSeconds: number }

/** Stop this much early: the time is only checked a few times a second, and the next topic must not be heard. */
const STOP_EARLY = 0.25

export const clipLength = (clip: Clip) => Math.max(0, clip.endSeconds - clip.startSeconds)

/** Time in the full video → time in the lesson, which always starts at 0:00. */
export const toLessonTime = (clip: Clip, videoTime: number) => Math.min(Math.max(0, videoTime - clip.startSeconds), clipLength(clip))

/** Time in the lesson → time in the full video, never outside the lesson. */
export const toVideoTime = (clip: Clip, lessonTime: number) => clip.startSeconds + Math.min(Math.max(0, lessonTime), clipLength(clip))

export const isOver = (clip: Clip, videoTime: number) => videoTime >= clip.endSeconds - STOP_EARLY

/** YouTube's player without its own controls, whose timeline would show the full video. */
export function embedUrl(clip: Clip, origin: string): string {
  const params = new URLSearchParams({
    enablejsapi: "1",
    origin,
    autoplay: "1",
    controls: "0",
    disablekb: "1",
    fs: "0",
    iv_load_policy: "3",
    playsinline: "1",
    rel: "0",
    start: String(Math.floor(clip.startSeconds)),
  })
  return `https://www.youtube-nocookie.com/embed/${encodeURIComponent(clip.videoId)}?${params}`
}

/** 133 → "2:13", 3730 → "1:02:10" */
export function clock(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor((s % 3600) / 60)
  const sec = String(s % 60).padStart(2, "0")
  return h ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`
}
