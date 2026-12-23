/**
 * Plans a course from a YouTube URL without saving it, and checks the result:
 *   npm run plan:source -- "<youtube url>" [--no-llm]
 * Prints every lesson (time range, length, title) and the modules, then verifies that lessons
 * tile each video with no gaps or overlaps and reports lesson lengths.
 */
import { connectMongo, disconnectMongo } from "../db/mongo.js"
import { fetchSource } from "../providers/youtube/youtubeApi.js"
import { planModules } from "../services/planning/modules.js"
import { planVideo } from "../services/planning/planVideo.js"
import { assertTiles } from "../services/planning/repair.js"
import { LESSON } from "../services/planning/rules.js"
import type { PlannedLesson } from "../services/planning/types.js"
import { ensureTranscript, getTranscriptLines, upsertVideos } from "../services/video.service.js"
import { clock } from "../utils/time.js"
import { parseYouTubeUrl } from "../utils/youtubeUrl.js"

async function main() {
  const input = process.argv.slice(2).find((a) => !a.startsWith("--"))
  const useLlm = !process.argv.includes("--no-llm")
  const source = input ? parseYouTubeUrl(input) : null
  if (!source) throw new Error('Usage: npm run plan:source -- "<youtube url>" [--no-llm]')

  const meta = await fetchSource(source)
  console.log(`"${meta.title}": ${meta.videos.length} video(s), ${clock(meta.totalSeconds)}. LLM: ${useLlm ? "on" : "off"}`)
  await connectMongo()
  await upsertVideos(meta.videos)

  const started = Date.now()
  const all: PlannedLesson[] = []
  for (const v of meta.videos) {
    await ensureTranscript(v.youtubeId).catch((e) => console.log(`  transcript failed for ${v.youtubeId}: ${e.message}`))
    const lines = await getTranscriptLines(v.youtubeId)
    const { lessons, stats } = await planVideo(v, lines, { courseTitle: meta.title, useLlm })
    assertTiles(lessons, { from: 0, to: v.durationSeconds })
    console.log(
      `\n▶ ${v.title} (${clock(v.durationSeconds)}, ${v.chapters.length} chapters): ${lessons.length} lessons` +
        ` [models: ${stats.models.join(", ") || "none"}, fallback windows: ${stats.fallbackWindows}, even splits: ${stats.evenSplits}]`
    )
    all.push(...lessons)
  }

  const titles = new Map(meta.videos.map((v) => [v.youtubeId, v.title]))
  const { modules, model } = await planModules(all, { courseTitle: meta.title, videoTitles: titles, useLlm })

  console.log(`\n${modules.length} modules (${model ?? "fallback"}):`)
  for (const m of modules) {
    console.log(`\n■ ${m.title}`)
    for (let p = m.fromPosition; p <= m.toPosition; p++) {
      const l = all[p - 1]!
      const mins = ((l.endSeconds - l.startSeconds) / 60).toFixed(1).padStart(5)
      console.log(`  ${String(p).padStart(3)}. ${clock(l.startSeconds)}–${clock(l.endSeconds)} ${mins} min  ${l.title}${l.sourceQuality === "metadata-only" ? "  [metadata-only]" : ""}`)
    }
  }

  // Checks
  const lens = all.map((l) => (l.endSeconds - l.startSeconds) / 60)
  const covered = modules.every((m, i) => m.fromPosition === (modules[i - 1]?.toPosition ?? 0) + 1) && modules.at(-1)!.toPosition === all.length
  const inTarget = lens.filter((x) => x >= LESSON.targetMinMinutes && x <= LESSON.targetMaxMinutes).length
  console.log(`\nChecks:
  lessons tile every video with no gaps/overlaps: yes (asserted per video)
  modules cover lessons 1..${all.length} in order: ${covered ? "yes" : "NO"}
  lessons: ${all.length}, shortest ${Math.min(...lens).toFixed(1)} min, longest ${Math.max(...lens).toFixed(1)} min, average ${(lens.reduce((a, b) => a + b, 0) / lens.length).toFixed(1)} min
  within 8–15 min: ${inTarget}/${all.length}; hard limits 4–18 min: ${lens.every((x) => x >= 4 && x <= 18) ? "all within" : "VIOLATED"}
  planning took ${((Date.now() - started) / 1000).toFixed(1)} s${chapterAlignment(all, meta.videos)}`)
  await disconnectMongo()
}

/** For videos with chapters: how many lesson starts land exactly on a chapter start (a rough accuracy measure). */
function chapterAlignment(lessons: PlannedLesson[], videos: { youtubeId: string; chapters: { startSeconds: number }[] }[]) {
  const withChapters = videos.filter((v) => v.chapters.length)
  if (!withChapters.length) return ""
  const starts = new Set(withChapters.flatMap((v) => v.chapters.map((c) => `${v.youtubeId}@${c.startSeconds}`)))
  const relevant = lessons.filter((l) => withChapters.some((v) => v.youtubeId === l.videoId))
  const onChapter = relevant.filter((l) => starts.has(`${l.videoId}@${l.startSeconds}`)).length
  return `\n  lesson starts on a chapter start: ${onChapter}/${relevant.length}`
}

main().catch(async (err) => {
  console.error(err instanceof Error ? `${err.name}: ${err.message}` : err)
  await disconnectMongo().catch(() => {})
  process.exit(1)
})
