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
  ollamaModel,
  openAiCompatibleModel,
  planModules as planModulesWith,
  planVideo as planVideoWith,
  SourceError,
  supadata,
  writeCourseDetails as writeCourseDetailsWith,
  writeLesson as writeLessonWith,
  writeQuiz as writeQuizWith,
  youtubeCaptions,
  type FetchedTranscript,
  type LlmModel,
  type PlannedLesson,
  type PlanVideo,
  type SourceMeta,
  type TranscriptProvider,
  type YouTubeSource,
} from "@learning-engine/course-generator"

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

/** The server's models (unless the caller brings its own) and its log. */
const withAi = <T extends { models?: LlmModel[] }>(options: T) => ({ ...options, models: options.models ?? configuredModels(), logger })

/** What a step takes, without the settings filled in here. */
type Input<Options> = Omit<Options, "models" | "logger" | "concurrency"> & { models?: LlmModel[] }

export const planVideo = (video: PlanVideo, lines: string, options: Input<Parameters<typeof planVideoWith>[2]>) =>
  planVideoWith(video, lines, { ...withAi(options), concurrency: env.LLM_CONCURRENCY })

export const planModules = (lessons: PlannedLesson[], options: Input<Parameters<typeof planModulesWith>[1]>) =>
  planModulesWith(lessons, withAi(options))

export const writeLesson = (input: Input<Parameters<typeof writeLessonWith>[0]>) => writeLessonWith(withAi(input))
export const writeCourseDetails = (input: Input<Parameters<typeof writeCourseDetailsWith>[0]>) => writeCourseDetailsWith(withAi(input))
export const writeQuiz = (input: Input<Parameters<typeof writeQuizWith>[0]>) => writeQuizWith(withAi(input))
