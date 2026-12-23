import { z, type ZodType } from "zod"

import type { GeneratorLogger } from "../logger.js"
import { LlmError, type ChatRequest, type LlmModel } from "./types.js"

export { LlmError } from "./types.js"
export type { LlmModel } from "./types.js"

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms))

/**
 * A model that kept failing (down, crashing, refusing connections) is skipped for a while, so a
 * course with dozens of planning calls doesn't wait through every retry for every call.
 */
const DOWN_FOR_MS = 60_000
const downUntil = new Map<string, number>()
const isDown = (id: string) => (downUntil.get(id) ?? 0) > Date.now()
/** For tests. */
export const resetModelHealth = () => downUntil.clear()

/** Thrown by an answer check when the JSON is valid but doesn't hold up (e.g. timestamps outside the window). */
export class BadAnswer extends Error {}

export type JsonResult<T> = { value: T; model: string }

export type JsonRequest<S extends ZodType, R = z.infer<S>> = {
  system: string
  user: string
  schema: S
  schemaName: string
  temperature?: number
  check?: (value: z.infer<S>) => R
  /** Tried in this order. */
  models: LlmModel[]
  label?: string
  logger?: GeneratorLogger
}

/**
 * Asks the chain for JSON matching `schema`, then runs `check` on it.
 * Per model: transient HTTP errors are retried with backoff; a malformed or invalid answer is sent
 * back once with what was wrong. Then the next model in the chain is tried.
 */
export async function generateJson<S extends ZodType, R = z.infer<S>>(opts: JsonRequest<S, R>): Promise<JsonResult<R>> {
  if (!opts.models.length) throw new LlmError("No LLM models configured", false)
  const jsonSchema = z.toJSONSchema(opts.schema, { target: "draft-7" }) as Record<string, unknown>
  const failures: string[] = []

  for (const model of opts.models) {
    if (isDown(model.id)) {
      failures.push(`${model.id}: skipped, failed recently`)
      continue
    }
    const req: ChatRequest = {
      system: opts.system,
      user: opts.user,
      schema: jsonSchema,
      schemaName: opts.schemaName,
      temperature: opts.temperature,
    }
    let corrected = false
    for (let attempt = 0; attempt < 4; attempt++) {
      let text: string
      try {
        text = (await model.chat(req)).text
      } catch (err) {
        const e = err instanceof LlmError ? err : new LlmError(String(err), true)
        if (e.retryable && attempt < 2) {
          await sleep(1000 * 2 ** attempt + Math.random() * 500)
          continue
        }
        if (e.retryable) downUntil.set(model.id, Date.now() + DOWN_FOR_MS)
        failures.push(e.message)
        break
      }

      const problem = (() => {
        let raw: unknown
        try {
          raw = JSON.parse(stripFences(text))
        } catch {
          return "The reply was not valid JSON."
        }
        const parsed = opts.schema.safeParse(raw)
        if (!parsed.success) {
          return `The JSON did not match the schema: ${parsed.error.issues
            .slice(0, 5)
            .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
            .join("; ")}`
        }
        try {
          return { value: (opts.check ? opts.check(parsed.data) : parsed.data) as R }
        } catch (err) {
          if (err instanceof BadAnswer) return err.message
          throw err
        }
      })()

      if (typeof problem !== "string") return { value: problem.value, model: model.id }

      opts.logger?.debug({ model: model.id, label: opts.label, problem }, "LLM answer rejected")
      if (corrected) {
        failures.push(`${model.id}: ${problem}`)
        break
      }
      corrected = true
      req.followUp = { assistant: text.slice(0, 8000), user: `${problem} Reply again with corrected JSON only.` }
    }
  }
  throw new LlmError(`All models failed${opts.label ? ` (${opts.label})` : ""}: ${failures.join(" | ")}`, false)
}

function stripFences(text: string) {
  const m = /^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/.exec(text)
  return m ? m[1]! : text
}

/** Runs `fn` over `items` with at most `limit` running at once; results keep the input order. */
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length)
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      const i = next++
      results[i] = await fn(items[i]!, i)
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker))
  return results
}

/** The same models, with at most `limit` requests running at once across all of them. */
export function limitRequests(models: LlmModel[], limit: number): LlmModel[] {
  let running = 0
  const waiting: (() => void)[] = []
  return models.map((model) => ({
    id: model.id,
    async chat(req) {
      if (running < Math.max(1, limit)) running++
      else await new Promise<void>((start) => waiting.push(start))
      try {
        return await model.chat(req)
      } finally {
        // Hand the place straight to the next one waiting, so nobody can slip in between.
        const next = waiting.shift()
        if (next) next()
        else running--
      }
    },
  }))
}
