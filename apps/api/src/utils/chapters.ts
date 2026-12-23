import { parseTimestamp } from "./time.js"

export type Chapter = { title: string; startSeconds: number }

// A line starting with a timestamp, optionally after a bullet or bracket: "0:00 Intro", "- 1:02:15 - Routing", "(12:30) Auth"
const LINE = /^\s*(?:[-*•▶►]\s*)?[[(]?(\d{1,2}(?::\d{1,2})?:\d{2})[\])]?\s*(?:[-–—:|.]\s*)?(.+?)\s*$/

/**
 * Chapters from a video description, following YouTube's own rules: at least 3, the first at 0:00,
 * in increasing order, each at least 10 seconds long, all inside the video. Otherwise none.
 */
export function parseChapters(description: string, durationSeconds: number): Chapter[] {
  const chapters: Chapter[] = []
  for (const line of description.split(/\r?\n/)) {
    const m = LINE.exec(line)
    if (!m) continue
    const startSeconds = parseTimestamp(m[1]!)
    const title = m[2]!.trim()
    if (startSeconds === null || !title) continue
    chapters.push({ title: title.slice(0, 200), startSeconds })
  }

  if (chapters.length < 3 || chapters[0]!.startSeconds !== 0) return []
  for (let i = 1; i < chapters.length; i++) {
    if (chapters[i]!.startSeconds - chapters[i - 1]!.startSeconds < 10) return []
  }
  const last = chapters.at(-1)!
  if (durationSeconds > 0 && durationSeconds - last.startSeconds < 10) return []
  return chapters
}
