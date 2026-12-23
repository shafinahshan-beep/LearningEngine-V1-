/**
 * Builds a course end to end through the real queue and worker, printing the build log live:
 *   npm run build:course -- "<youtube url>" [--regenerate]
 * The course is saved as a draft (nothing is published).
 */
import { clock } from "@learning-engine/course-generator"

import { connectMongo, disconnectMongo } from "../db/mongo.js"
import { closeQueue } from "../jobs/queue.js"
import { startCourseWorker } from "../jobs/worker.js"
import { Course, CourseModule, Lesson } from "../models/index.js"
import { buildStatus, startGeneration } from "../services/generation.service.js"

const url = process.argv.slice(2).find((a) => !a.startsWith("--"))
if (!url) throw new Error('Usage: npm run build:course -- "<youtube url>" [--regenerate]')

await connectMongo()
const worker = startCourseWorker()
const started = Date.now()
const { courseId, status } = await startGeneration({ url, regenerate: process.argv.includes("--regenerate") })
console.log(`Course ${courseId}: ${status}`)

const seen = new Map<string, string>()
for (;;) {
  const s = await buildStatus(courseId)
  for (const row of s.log) {
    const line = `${row.state === "done" ? "✓" : row.state === "failed" ? "✗" : "…"} ${row.label}${row.detail ? `: ${row.detail}` : ""}`
    if (seen.get(row.step) !== line && row.state !== "running") {
      seen.set(row.step, line)
      console.log(`[${String(s.generation?.progress ?? 0).padStart(3)}%] ${line}`)
    }
  }
  const state = s.generation?.state
  if (state === "completed" || state === "failed" || (status === "exists" && !s.running)) break
  await new Promise((r) => setTimeout(r, 1500))
}

const course = (await Course.findById(courseId).lean())!
console.log(`\n${course.generation?.state?.toUpperCase()} in ${((Date.now() - started) / 60000).toFixed(1)} min: "${course.title}" (${course.slug})`)
if (course.generation?.error) console.log(`Error: ${course.generation.error}`)
for (const w of course.generation?.warnings ?? []) console.log(`Warning: ${w}`)
console.log(`Level: ${course.level}. ${course.description}`)
console.log(`Objectives: ${course.learningObjectives.join(" | ")}`)

const modules = await CourseModule.find({ courseId }).sort({ position: 1 }).lean()
const lessons = await Lesson.find({ courseId }).sort({ position: 1 }).lean()
for (const m of modules) {
  console.log(`\n■ ${m.title}`)
  for (const l of lessons.filter((x) => String(x.moduleId) === String(m._id))) {
    console.log(`  ${String(l.position).padStart(3)}. ${clock(l.startSeconds)}–${clock(l.endSeconds)} [${l.notesStatus}] ${l.title}`)
  }
}
const sample = lessons.find((l) => l.notesStatus === "written")
if (sample) console.log(`\nSample notes, lesson ${sample.position} "${sample.title}":\n${JSON.stringify(sample.notes, null, 2)}`)

await worker.close()
await closeQueue()
await disconnectMongo()
process.exit(0)
