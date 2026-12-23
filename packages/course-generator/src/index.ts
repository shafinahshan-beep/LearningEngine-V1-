/** Everything other code may use. Import from the package, never from a file inside it. */
export { BadAnswer, generateJson, LlmError, mapLimit, type JsonRequest, type JsonResult, type LlmModel } from "./llm/index.js"
export { ollamaModel } from "./llm/ollama.js"
export { openAiCompatibleModel } from "./llm/openaiCompatible.js"
export type { ChatReply, ChatRequest } from "./llm/types.js"
export type { GeneratorLogger } from "./logger.js"
export {
  fetchTranscript,
  TranscriptProviderError,
  type FetchedTranscript,
  type TranscriptOptions,
  type TranscriptProvider,
} from "./transcript/index.js"
export { supadata } from "./transcript/supadata.js"
export type { TranscriptResult } from "./transcript/types.js"
export { youtubeCaptions } from "./transcript/youtubeCaptions.js"
export { parseChapters, type Chapter } from "./utils/chapters.js"
export { clock, parseIsoDuration, parseTimestamp } from "./utils/time.js"
export {
  chunksToLines,
  hasEnoughSpeech,
  lastLineSeconds,
  lineSeconds,
  normalizeManualTranscript,
  sliceLines,
  type CaptionChunk,
} from "./utils/transcriptLines.js"
export { parseYouTubeUrl, playlistUrl, watchUrl, type YouTubeSource } from "./utils/youtubeUrl.js"
export { fetchSource, SOURCE_LIMITS, SourceError, type SourceErrorCode, type SourceMeta, type VideoMeta } from "./youtube/youtubeApi.js"
