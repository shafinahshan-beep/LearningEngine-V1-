import "dotenv/config"
import { z } from "zod"

const optional = z.string().optional().transform((v) => v || undefined)

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  CORS_ORIGINS: z
    .string()
    .default("http://localhost:5173")
    .transform((v) =>
      v
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean)
    ),
  MONGODB_URI: z.string().min(1),
  REDIS_URL: z.string().min(1).default("redis://localhost:6381"),
  JWT_SECRET: z.string().min(32, "JWT_SECRET must be at least 32 characters"),
  JWT_EXPIRES_IN: z.string().default("12h"),
  YOUTUBE_API_KEY: z.string().optional(),
  /** Transcript providers to try, in order. Known: youtube (free), supadata (paid key). */
  TRANSCRIPT_PROVIDERS: z
    .string()
    .default("youtube")
    .transform((v) => v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)),
  /** Preferred caption language (e.g. "en"). Empty: the video's spoken language. */
  TRANSCRIPT_LANGUAGE: z.string().optional().transform((v) => v || undefined),
  SUPADATA_API_KEY: z.string().optional(),

  /** LLM fallback chain, tried in order: "ollama:<model>" or "openai:<model>" (any OpenAI-compatible API). */
  LLM_MODELS: z
    .string()
    .default("ollama:qwen3.5:9b")
    .transform((v) => v.split(",").map((s) => s.trim()).filter(Boolean)),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(180_000),
  /** LLM calls running at once. Keep low for a local model. */
  LLM_CONCURRENCY: z.coerce.number().int().min(1).max(32).default(2),
  OLLAMA_BASE_URL: z.string().default("http://localhost:11434"),
  OLLAMA_NUM_CTX: z.coerce.number().int().positive().default(16_384),
  OPENAI_BASE_URL: z.string().default("https://api.openai.com/v1"),
  OPENAI_API_KEY: z.string().optional(),

  /** Run the course-generation worker inside the API process (simplest for development). */
  RUN_WORKER: z
    .enum(["true", "false"])
    .default("true")
    .transform((v) => v === "true"),
  /**
   * How many reverse proxies sit in front of the API (0 = none). Only with a proxy may the client IP
   * be read from X-Forwarded-For; otherwise anyone could fake it and dodge the rate limits.
   */
  TRUST_PROXY: z.coerce.number().int().min(0).max(5).default(0),
  /** Longest wait for one transcript provider before trying the next. */
  TRANSCRIPT_TIMEOUT_MS: z.coerce.number().int().min(5000).default(60_000),
  /** Redis key prefix for the job queue (tests use their own). */
  QUEUE_PREFIX: z.string().default("bull"),

  /** Address of the student website, for the links in emails. Never taken from the request, which could be forged. */
  SITE_URL: z.url({ protocol: /^https?$/ }).default("http://localhost:5174").transform((v) => v.replace(/\/+$/, "")),
  /** Mail server for password resets. Empty: no email in production, emails in the log in development. */
  SMTP_HOST: optional,
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: optional,
  SMTP_PASSWORD: optional,
  MAIL_FROM: optional,
}).refine((e) => !e.SMTP_HOST || e.MAIL_FROM, {
  path: ["MAIL_FROM"],
  message: "Set the sender address, e.g. Learning Engine <no-reply@example.com>",
}).refine((e) => e.NODE_ENV !== "production" || !e.JWT_SECRET.startsWith("change-me"), {
  path: ["JWT_SECRET"],
  message: "JWT_SECRET is still the example value; anyone could sign in as admin with it",
})

export type Env = z.infer<typeof schema>

function load(): Env {
  const parsed = schema.safeParse(process.env)
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  ${i.path.join(".")}: ${i.message}`)
      .join("\n")
    throw new Error(`Invalid environment configuration:\n${issues}`)
  }
  return parsed.data
}

export const env = load()
export const isProd = env.NODE_ENV === "production"
export const isTest = env.NODE_ENV === "test"
