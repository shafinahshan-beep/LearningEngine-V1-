/**
 * The course generator, set up from this server's environment. The package itself never reads the
 * environment: every key and setting it needs is passed in here.
 *
 * The settings are read on each call, so a caller (or a test) can still pass its own models or
 * providers instead.
 */
import {
  fetchSource as fetchYouTubeSource,
  fetchTranscript as fetchTranscriptFrom,
  generateJson as askModels,
  ollamaModel,
  openAiCompatibleModel,
  SourceError,
  supadata,
  youtubeCaptions,
  type FetchedTranscript,
  type JsonRequest,
  type JsonResult,
  type LlmModel,
  type SourceMeta,
  type TranscriptProvider,
  type YouTubeSource,
} from "@learning-engine/course-generator"
import type { z, ZodType } from "zod"

import { env } from "./config/env.js"
import { logger } from "./utils/logger.js"

/**
 * The model chain from LLM_MODELS, e.g. "ollama:qwen3.5:9b,openai:gpt-4.1-mini".
 * The part before the first colon picks the adapter; the rest is the model name.
 */
export function configuredModels(spec: string[] = env.LLM_MODELS): LlmModel[] {
  return spec.map((entry) => {
    const i = entry.indexOf(":")
    const kind = i === -1 ? "" : entry.slice(0, i)
    const model = entry.slice(i + 1)
    if (kind === "ollama") return ollamaModel(model, env.OLLAMA_BASE_URL, env.LLM_TIMEOUT_MS, env.OLLAMA_NUM_CTX)
    if (kind === "openai") return openAiCompatibleModel(model, env.OPENAI_BASE_URL, env.OPENAI_API_KEY, env.LLM_TIMEOUT_MS)
    throw new Error(`LLM_MODELS entry "${entry}" must start with "ollama:" or "openai:"`)
  })
}

const TRANSCRIPT_PROVIDERS: Record<string, () => TranscriptProvider> = {
  youtube: () => youtubeCaptions,
  supadata: () => supadata(env.SUPADATA_API_KEY),
}

export function configuredProviders(names: string[] = env.TRANSCRIPT_PROVIDERS): TranscriptProvider[] {
  return names.map((n) => {
    const provider = TRANSCRIPT_PROVIDERS[n]
    if (!provider) throw new Error(`Unknown transcript provider "${n}". Known: ${Object.keys(TRANSCRIPT_PROVIDERS).join(", ")}`)
    return provider()
  })
}

export async function fetchSource(source: YouTubeSource): Promise<SourceMeta> {
  if (!env.YOUTUBE_API_KEY) throw new SourceError("NOT_CONFIGURED", "YOUTUBE_API_KEY is not set on the server.")
  return fetchYouTubeSource(source, env.YOUTUBE_API_KEY)
}

export async function fetchTranscript(
  videoId: string,
  providers: TranscriptProvider[] = configuredProviders(),
  language = env.TRANSCRIPT_LANGUAGE
): Promise<FetchedTranscript | null> {
  return fetchTranscriptFrom(videoId, { providers, language, timeoutMs: env.TRANSCRIPT_TIMEOUT_MS, logger })
}

export async function generateJson<S extends ZodType, R = z.infer<S>>(
  request: Omit<JsonRequest<S, R>, "models" | "logger"> & { models?: LlmModel[] }
): Promise<JsonResult<R>> {
  return askModels<S, R>({ ...request, models: request.models ?? configuredModels(), logger })
}
