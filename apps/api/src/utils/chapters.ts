import { parseTimestamp } from "./time.js"

export type Chapter = { title: string; startSeconds: number }

// Zero-width and other invisible characters creators paste into descriptions ("(00:00​)").
const INVISIBLE = /[\u200B-\u200D\u2060\uFEFF]/g
// A timestamp not touching other digits or colons: "0:00", "12:34", "1:02:15".
const STAMP = /(?<![\d:])(\d{1,2}(?::\d{2})?:\d{2})(?![\d:])/
// Leading decoration: emoji, bullets, brackets, dashes... anything that isn't a letter or digit.
const LEAD = /^[^\p{L}\p{N}]+/u
const TRAIL = /[\s\-–—:|.,]+$/u

/** "⌨️ (0:00) Introduction", "0:00 - Intro", "Intro 0:00", "- 1:02:15 | Routing" → { title, seconds } */
function parseLine(raw: string): Chapter | null {
  const line = raw.replace(INVISIBLE, "").trim()
  const m = STAMP.exec(line)
  if (!m) return null
  const startSeconds = parseTimestamp(m[1]!)
  if (startSeconds === null) return null

  const before = line.slice(0, m.index)
  const after = line.slice(m.index + m[0].length)
  // The title is on whichever side has words; text on both sides isn't a chapter line.
  const hasWords = (s: string) => /[\p{L}\p{N}]/u.test(s)
  if (hasWords(before) && hasWords(after)) return null
  const side = hasWords(after) ? after : before
  const title = side
    .replace(/^\s*[)\]]/, "")
    .replace(/[([]\s*$/, "")
    .replace(LEAD, "")
    .replace(TRAIL, "")
    .trim()
  return title ? { title: title.slice(0, 200), startSeconds } : null
}

/**
 * Chapters from a video description, following YouTube's own rules: at least 3, the first at 0:00,
 * in increasing order, each at least 10 seconds long, all inside the video. Otherwise none.
 */
export function parseChapters(description: string, durationSeconds: number): Chapter[] {
  const chapters = description
    .split(/\r?\n/)
    .map(parseLine)
    .filter((c): c is Chapter => c !== null)

  if (chapters.length < 3 || chapters[0]!.startSeconds !== 0) return []
  for (let i = 1; i < chapters.length; i++) {
    if (chapters[i]!.startSeconds - chapters[i - 1]!.startSeconds < 10) return []
  }
  const last = chapters.at(-1)!
  if (durationSeconds > 0 && durationSeconds - last.startSeconds < 10) return []
  return chapters
}
