/** ISO 8601 duration from the YouTube API ("PT1H2M3S", "P1DT2H") to seconds. 0 for live/unknown. */
export function parseIsoDuration(iso: string | null | undefined): number {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(iso ?? "")
  if (!m) return 0
  const [, d = "0", h = "0", min = "0", s = "0"] = m
  return Number(d) * 86400 + Number(h) * 3600 + Number(min) * 60 + Math.round(Number(s))
}

/** "1:02:03", "12:34" or "0:05" to seconds; null if it isn't a timestamp. */
export function parseTimestamp(stamp: string): number | null {
  const m = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})$/.exec(stamp.trim())
  if (!m) return null
  const [, h, min = "0", s = "0"] = m
  if (Number(s) > 59 || (h !== undefined && Number(min) > 59)) return null
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s)
}

/** Seconds to "HH:MM:SS". */
export function clock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds))
  return [Math.floor(s / 3600), Math.floor((s % 3600) / 60), s % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":")
}
