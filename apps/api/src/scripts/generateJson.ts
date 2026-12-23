/**
 * Makes a course from a YouTube link and saves it as a JSON file, without MongoDB, Redis or the server:
 *   npm run generate:json -- "<youtube url>" [--out course.json] [--title "..."] [--level beginner]
 * Uses the same AI, captions and YouTube settings as the server. Nothing is added to the dashboard.
 */
import { existsSync } from "node:fs"
import { writeFile } from "node:fs/promises"
import { dirname, resolve } from "node:path"
import { parseArgs } from "node:util"
import { clock, COURSE_LEVELS, CourseGenerator, type CourseLevel } from "@learning-engine/course-generator"

import { env } from "../config/env.js"
import { configuredModels, configuredProviders } from "../generator.js"
import { logger } from "../utils/logger.js"

const USAGE = `Usage: npm run generate:json -- "<youtube url>" [--out course.json] [--title "..."] [--level ${COURSE_LEVELS.join("|")}]`

function readArgs() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: "string", default: "course.json" }, title: { type: "string" }, level: { type: "string" } },
  })
  const [url, ...extra] = positionals
  if (!url || extra.length) throw new Error(USAGE)
  if (values.level && !COURSE_LEVELS.includes(values.level as CourseLevel)) throw new Error(`--level must be one of: ${COURSE_LEVELS.join(", ")}`)
  // npm runs this inside apps/api; INIT_CWD is the folder the command was typed in.
  const file = resolve(process.env.INIT_CWD ?? process.cwd(), values.out)
  // Better to find out now than after minutes of work.
  if (!existsSync(dirname(file))) throw new Error(`The folder ${dirname(file)} doesn't exist`)
  return { url, file, title: values.title, level: values.level as CourseLevel | undefined }
}

async function main() {
  const { url, file, title, level } = readArgs()
  const generator = new CourseGenerator({
    youtubeApiKey: env.YOUTUBE_API_KEY ?? "",
    models: configuredModels(),
    transcriptProviders: configuredProviders(),
    transcriptLanguage: env.TRANSCRIPT_LANGUAGE,
    transcriptTimeoutMs: env.TRANSCRIPT_TIMEOUT_MS,
    concurrency: env.LLM_CONCURRENCY,
    logger,
  })

  const started = Date.now()
  let last = ""
  const course = await generator.generate(
    { url, title, level },
    {
      onProgress: ({ stage, percent }) => {
        const line = `[${String(percent).padStart(3)}%] ${stage}`
        if (line !== last) console.log(line)
        last = line
      },
    }
  )
  await writeFile(file, JSON.stringify(course, null, 2) + "\n")

  const lessons = course.modules.flatMap((m) => m.lessons)
  console.log(`\n"${course.title}" (${course.level}, ${clock(course.totalSeconds)}): ${course.modules.length} module(s), ${lessons.length} lesson(s), ${((Date.now() - started) / 60_000).toFixed(1)} min`)
  for (const m of course.modules) {
    console.log(`\n■ ${m.title}`)
    for (const l of m.lessons) console.log(`  ${String(l.position).padStart(3)}. ${clock(l.startSeconds)}–${clock(l.endSeconds)} [${l.notesStatus}] ${l.title}`)
  }
  for (const w of course.warnings) console.log(`\nWarning: ${w}`)
  console.log(`\nSaved to ${file}`)
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err)
  // Not process.exit(): on Windows that crashes while a connection is still closing.
  process.exitCode = 1
})
