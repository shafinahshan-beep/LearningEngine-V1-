import { z } from "zod"

import { BadAnswer, generateJson, LlmError, type LlmModel } from "../llm/index.js"
import type { GeneratorLogger } from "../logger.js"
import { MODULES_SYSTEM } from "./prompts.js"
import { MAX_OUTLINE_CHARS, MODULES } from "./rules.js"
import type { PlannedLesson } from "./types.js"

export type PlannedModule = {
  /** 1-based positions, inclusive. */
  fromPosition: number
  toPosition: number
  title: string
  description: string
  learningObjectives: string[]
}

const modulesSchema = z.object({
  modules: z
    .array(
      z.object({
        startsAtLessonPosition: z.number().int(),
        title: z.string().min(1).max(100),
        description: z.string().max(600),
        learningObjectives: z.array(z.string().max(200)).max(6),
      })
    )
    .min(1)
    .max(60),
})

type ProposedModule = z.infer<typeof modulesSchema>["modules"][number]

/**
 * Turns proposed module starts into contiguous modules covering lessons 1..count:
 * sorted, clamped, deduped, first at 1; modules under MODULES.minLessons merged into the previous
 * one; modules over MODULES.maxLessons split in two (or more).
 */
export function repairModules(proposed: ProposedModule[], count: number): PlannedModule[] {
  let starts = proposed
    .map((m) => ({ ...m, start: Math.min(Math.max(1, Math.round(m.startsAtLessonPosition)), count) }))
    .sort((a, b) => a.start - b.start)
    .filter((m, i, all) => i === 0 || m.start !== all[i - 1]!.start)
  if (!starts.length) return []
  starts[0]!.start = 1

  const size = (i: number) => (starts[i + 1]?.start ?? count + 1) - starts[i]!.start
  for (let i = starts.length - 1; i >= 1; i--) if (size(i) < MODULES.minLessons) starts.splice(i, 1)
  while (starts.length > 1 && size(0) < MODULES.minLessons) {
    starts.splice(1, 1)
  }

  const out: PlannedModule[] = []
  starts.forEach((m, i) => {
    const from = m.start
    const to = (starts[i + 1]?.start ?? count + 1) - 1
    const parts = Math.ceil((to - from + 1) / MODULES.maxLessons)
    for (let p = 0; p < parts; p++) {
      const a = from + Math.round(((to - from + 1) * p) / parts)
      const b = from + Math.round(((to - from + 1) * (p + 1)) / parts) - 1
      out.push({
        fromPosition: a,
        toPosition: b,
        title: parts > 1 ? `${m.title} (part ${p + 1})` : m.title,
        description: m.description,
        learningObjectives: m.learningObjectives,
      })
    }
  })
  return out
}

/** Without the LLM: one module per video when that gives sensible sizes, otherwise runs of ~8 lessons. */
export function fallbackModules(lessons: PlannedLesson[], videoTitles: Map<string, string>): PlannedModule[] {
  const byVideo: PlannedModule[] = []
  lessons.forEach((l, i) => {
    const last = byVideo.at(-1)
    if (last && lessons[i - 1]?.videoId === l.videoId) last.toPosition = i + 1
    else byVideo.push({ fromPosition: i + 1, toPosition: i + 1, title: videoTitles.get(l.videoId) ?? l.title, description: "", learningObjectives: [] })
  })
  const sizes = byVideo.map((m) => m.toPosition - m.fromPosition + 1)
  if (byVideo.length > 1 && byVideo.length <= 30 && Math.max(...sizes) <= MODULES.maxLessons) return byVideo

  const count = lessons.length
  const groups = Math.max(1, Math.round(count / MODULES.targetLessons))
  return Array.from({ length: groups }, (_, g) => {
    const from = Math.round((count * g) / groups) + 1
    const to = Math.round((count * (g + 1)) / groups)
    // A lesson's title says little about a whole group, so fallback groups are numbered.
    return { fromPosition: from, toPosition: to, title: `Section ${g + 1}`, description: "", learningObjectives: [] }
  })
}

/** Groups the course's lessons (in final order) into modules. Falls back to fallbackModules if every model fails. */
export async function planModules(
  lessons: PlannedLesson[],
  opts: { courseTitle: string; videoTitles: Map<string, string>; models: LlmModel[]; useLlm?: boolean; logger?: GeneratorLogger }
): Promise<{ modules: PlannedModule[]; model: string | null }> {
  // A short course is one module; nothing to ask the model.
  if (lessons.length <= MODULES.minLessons + 1) {
    const single = { fromPosition: 1, toPosition: lessons.length, title: opts.courseTitle, description: "", learningObjectives: [] }
    return { modules: [single], model: null }
  }
  if (opts.useLlm === false) return { modules: fallbackModules(lessons, opts.videoTitles), model: null }

  const full = lessons.map((l, i) => `${i + 1}. ${l.title}${l.summary ? `: ${l.summary}` : ""}`).join("\n")
  const list = full.length <= MAX_OUTLINE_CHARS ? full : lessons.map((l, i) => `${i + 1}. ${l.title}`).join("\n")
  try {
    const { value, model } = await generateJson({
      system: MODULES_SYSTEM,
      user: `Course: ${opts.courseTitle}\n${lessons.length} lessons:\n${list}`,
      schema: modulesSchema,
      schemaName: "course_modules",
      models: opts.models,
      logger: opts.logger,
      label: "modules",
      check: ({ modules }) => {
        const repaired = repairModules(modules, lessons.length)
        if (!repaired.length) throw new BadAnswer("No usable modules. Give each module a startsAtLessonPosition between 1 and " + lessons.length + ".")
        return repaired
      },
    })
    return { modules: value, model }
  } catch (err) {
    if (!(err instanceof LlmError)) throw err
    opts.logger?.warn({ err: err.message }, "Module grouping fell back to per-video / fixed-size groups")
    return { modules: fallbackModules(lessons, opts.videoTitles), model: null }
  }
}
