import "dotenv/config"
import { z } from "zod"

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
