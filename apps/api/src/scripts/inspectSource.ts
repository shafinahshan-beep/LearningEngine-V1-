/**
 * Checks a YouTube URL end to end without building a course:
 *   npm run inspect:source -- "<youtube url>" [--refresh]   (--refresh re-fetches cached transcripts)
 * With YOUTUBE_API_KEY set: fetches metadata, caches the videos, fetches each transcript, prints a table.
 * Without it: for a single video, only checks that a transcript can be fetched.
 */
import { env } from "../config/env.js"
import { connectMongo, disconnectMongo } from "../db/mongo.js"
import { fetchTranscript } from "../providers/transcript/index.js"
import { fetchSource } from "../providers/youtube/youtubeApi.js"
import { ensureTranscript, upsertVideos } from "../services/video.service.js"
import { clock } from "../utils/time.js"
import { lastLineSeconds } from "../utils/transcriptLines.js"
import { parseYouTubeUrl } from "../utils/youtubeUrl.js"

async function main() {
  const input = process.argv.slice(2).find((a) => !a.startsWith("--"))
  const source = input ? parseYouTubeUrl(input) : null
  if (!source) {
    console.error('Usage: npm run inspect:source -- "<youtube video or playlist url>"')
    process.exit(1)
  }
  console.log(`Source: ${source.type} ${source.id}`)

  if (!env.YOUTUBE_API_KEY) {
    console.log("YOUTUBE_API_KEY is not set: skipping metadata.")
    if (source.type === "playlist") return console.log("A playlist needs the API key to list its videos.")
    const started = Date.now()
    const t = await fetchTranscript(source.id)
    if (!t) return console.log("No captions for this video.")
    const lines = t.lines.split("\n")
    console.log(
      `Transcript: ${lines.length} lines, ${t.kind} captions in "${t.language}" via ${t.provider}, ` +
        `spoken to ${clock(lastLineSeconds(t.lines))}, ${Date.now() - started} ms`
    )
    console.log(lines.slice(0, 3).join("\n") + "\n...\n" + lines.slice(-2).join("\n"))
    return
  }

  const meta = await fetchSource(source)
  console.log(`"${meta.title}" by ${meta.channelTitle}: ${meta.videos.length} videos, ${clock(meta.totalSeconds)} total, ${meta.skipped} skipped`)

  await connectMongo()
  await upsertVideos(meta.videos)
  console.table(
    await meta.videos.reduce(
      async (rowsP, v, i) => {
        const rows = await rowsP
        let transcript: string
        try {
          const t = await ensureTranscript(v.youtubeId, { force: process.argv.includes("--refresh") })
          transcript = t.status === "unavailable" ? "none" : `${t.lineCount} lines (${t.language})${t.cached ? " cached" : ""}`
        } catch (err) {
          transcript = `FAILED: ${(err as Error).message.slice(0, 60)}`
        }
        rows.push({ "#": i + 1, id: v.youtubeId, title: v.title.slice(0, 45), length: clock(v.durationSeconds), chapters: v.chapters.length, transcript })
        return rows
      },
      Promise.resolve([] as Record<string, unknown>[])
    )
  )
  await disconnectMongo()
}

main().catch(async (err) => {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : err)
  await disconnectMongo().catch(() => {})
  process.exit(1)
})
