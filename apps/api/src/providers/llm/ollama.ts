/** Local models through Ollama's native API (structured outputs via `format`, thinking turned off). */
import { isRetryableStatus, LlmError, type ChatRequest, type LlmModel } from "./types.js"

export function ollamaModel(model: string, baseUrl: string, timeoutMs: number, numCtx: number): LlmModel {
  return {
    id: `ollama:${model}`,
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
        res = await fetch(`${baseUrl.replace(/\/$/, "")}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            model,
            stream: false,
            // Thinking mode makes each call take minutes and adds nothing for this kind of task.
            think: false,
            format: req.schema,
            options: { temperature: req.temperature ?? 0.2, num_ctx: numCtx },
            messages,
          }),
          signal: AbortSignal.timeout(timeoutMs),
        })
      } catch (err) {
        throw new LlmError(`ollama ${model}: ${(err as Error).message}`, true)
      }
      const body = (await res.json().catch(() => ({}))) as {
        message?: { content?: string }
        error?: string
        prompt_eval_count?: number
        eval_count?: number
      }
      if (!res.ok || body.error) {
        throw new LlmError(`ollama ${model}: HTTP ${res.status} ${body.error ?? ""}`.trim(), isRetryableStatus(res.status))
      }
      return { text: body.message?.content ?? "", promptTokens: body.prompt_eval_count, completionTokens: body.eval_count }
    },
  }
}
