/**
 * Any OpenAI-compatible chat completions endpoint (OpenAI, OpenRouter, Groq, Together, Nebius,
 * vLLM, LM Studio...). Uses `response_format: json_schema`.
 */
import { isRetryableStatus, LlmError, type ChatRequest, type LlmModel } from "./types.js"

export function openAiCompatibleModel(model: string, baseUrl: string, apiKey: string | undefined, timeoutMs: number): LlmModel {
  return {
    id: `openai:${model}`,
    async chat(req: ChatRequest) {
      const messages = [
        { role: "system", content: req.system },
        { role: "user", content: req.user },
        ...(req.followUp
          ? [
              { role: "assistant", content: req.followUp.assistant },
              { role: "user", content: req.followUp.user },
            ]
          : []),
      ]
      let res: Response
      try {
        res = await fetch(`${baseUrl.replace(/\/$/, "")}/chat/completions`, {
          method: "POST",
          headers: { "Content-Type": "application/json", ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}) },
          body: JSON.stringify({
            model,
            messages,
            temperature: req.temperature ?? 0.2,
            response_format: { type: "json_schema", json_schema: { name: req.schemaName, schema: req.schema } },
          }),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (err) {
        throw new LlmError(`openai ${model}: ${(err as Error).message}`, true)
      }
      const body = (await res.json().catch(() => ({}))) as {
        choices?: { message?: { content?: string } }[]
        usage?: { prompt_tokens?: number; completion_tokens?: number }
        error?: { message?: string }
      }
      if (!res.ok) {
        throw new LlmError(`openai ${model}: HTTP ${res.status} ${body.error?.message ?? ""}`.trim(), isRetryableStatus(res.status))
      }
      return {
        text: body.choices?.[0]?.message?.content ?? "",
        promptTokens: body.usage?.prompt_tokens,
        completionTokens: body.usage?.completion_tokens,
      }
    },
  }
}
