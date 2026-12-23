export type ChatRequest = {
  system: string
  user: string
  /** JSON Schema the reply must follow (structured output). */
  schema: Record<string, unknown>
  schemaName: string
  temperature?: number
  /** Extra messages for a retry, e.g. the previous bad answer and what was wrong with it. */
  followUp?: { assistant: string; user: string }
}

export type ChatReply = { text: string; promptTokens?: number; completionTokens?: number }

/** One model at one endpoint. Throws LlmError; `retryable` says whether trying again might help. */
export interface LlmModel {
  /** e.g. "ollama:qwen3.5:9b" */
  readonly id: string
  chat(req: ChatRequest): Promise<ChatReply>
}

export class LlmError extends Error {
  constructor(
    message: string,
    public readonly retryable: boolean
  ) {
    super(message)
    this.name = "LlmError"
  }
}

/** HTTP statuses worth retrying: rate limited, overloaded, or a server hiccup. */
export const isRetryableStatus = (status: number) => status === 408 || status === 429 || status >= 500
