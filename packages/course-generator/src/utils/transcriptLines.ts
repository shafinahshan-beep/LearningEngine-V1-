import { clock } from "./time.js"

/**
 * Transcripts are stored as plain lines, one per caption, each prefixed with its start time:
 *   [00:00:08] so today we're going to build a REST API
 * The planner picks lesson start times from these, and each lesson is written from only its slice.
 */
export type CaptionChunk = { text: string; offsetMs: number }

const LINE = /^\[(\d{2}):(\d{2}):(\d{2})\]\s?(.*)$/

export function chunksToLines(chunks: CaptionChunk[]): string {
  return chunks
    .map((c) => ({ at: c.offsetMs / 1000, text: decodeEntities(c.text).replace(/\s+/g, " ").trim() }))
    .filter((c) => c.text)
    .sort((a, b) => a.at - b.at)
    .map((c) => `[${clock(c.at)}] ${c.text}`)
    .join("\n")
}

/** The second a line starts at, or null if it isn't a transcript line. */
export function lineSeconds(line: string): number | null {
  const m = LINE.exec(line)
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null
}

/** Lines with fromSeconds <= t < toSeconds. */
export function sliceLines(lines: string, fromSeconds: number, toSeconds: number): string {
  return lines
    .split("\n")
    .filter((line) => {
      const at = lineSeconds(line)
      return at !== null && at >= fromSeconds && at < toSeconds
    })
    .join("\n")
}

/** Below this much spoken text (music, silence, missing captions) anything written about a lesson would be made up. */
const MIN_SPOKEN_CHARS = 300
export const hasEnoughSpeech = (lines: string) =>
  lines.replace(/^\[\d{2}:\d{2}:\d{2}\]\s*/gm, "").replace(/\s+/g, " ").trim().length >= MIN_SPOKEN_CHARS

/** Seconds of the last line, roughly the spoken length of the transcript. */
export function lastLineSeconds(lines: string): number {
  const last = lines.trimEnd().split("\n").at(-1)
  return last ? (lineSeconds(last) ?? 0) : 0
}

// ---------------------------------------------------------------------------------------------
// Manual uploads: SubRip (.srt), WebVTT (.vtt) or already-formatted "[HH:MM:SS] text" lines.
// ---------------------------------------------------------------------------------------------

const CUE_TIME = /(\d{1,2}:)?(\d{1,2}):(\d{2})[.,](\d{1,3})\s*-->/

function cueStartMs(line: string): number | null {
  const m = CUE_TIME.exec(line)
  if (!m) return null
  const h = m[1] ? Number(m[1].slice(0, -1)) : 0
  return ((h * 60 + Number(m[2])) * 60 + Number(m[3])) * 1000 + Number(m[4]!.padEnd(3, "0"))
}

/** Parses SRT or VTT cues into chunks. Cue numbers, styling tags and NOTE blocks are dropped. */
export function parseSubtitleFile(content: string): CaptionChunk[] {
  const chunks: CaptionChunk[] = []
  const blocks = content.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").split(/\n{2,}/)
  for (const block of blocks) {
    const lines = block.split("\n")
    const timeIdx = lines.findIndex((l) => CUE_TIME.test(l))
    if (timeIdx === -1) continue
    const offsetMs = cueStartMs(lines[timeIdx]!)!
    const text = lines
      .slice(timeIdx + 1)
      .join(" ")
      .replace(/<[^>]+>/g, "")
      .trim()
    if (text) chunks.push({ text, offsetMs })
  }
  return dedupeRolling(chunks)
}

/**
 * Auto-generated captions often repeat the previous cue's words ("rolling" captions). Keep only
 * the new words so the transcript reads normally.
 */
function dedupeRolling(chunks: CaptionChunk[]): CaptionChunk[] {
  const out: CaptionChunk[] = []
  let prevFull = "" // the previous cue as written, before its repeated words were removed
  for (const c of chunks) {
    if (c.text === prevFull) continue
    if (prevFull && c.text.startsWith(prevFull + " ")) {
      out.push({ text: c.text.slice(prevFull.length + 1), offsetMs: c.offsetMs })
    } else {
      out.push(c)
    }
    prevFull = c.text
  }
  return out
}

/** Accepts SRT, VTT or "[HH:MM:SS] text" lines and returns normalized lines. Empty string if nothing usable. */
export function normalizeManualTranscript(content: string): string {
  if (CUE_TIME.test(content)) return chunksToLines(parseSubtitleFile(content))
  const lines = content
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter((l) => lineSeconds(l) !== null)
  return lines.join("\n")
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'", nbsp: " " }
function decodeEntities(s: string): string {
  return s.replace(/&(#?\w+);/g, (m, e: string) => ENTITIES[e] ?? m)
}
