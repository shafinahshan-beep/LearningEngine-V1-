import { afterEach, describe, expect, it, vi } from "vitest"

const load = () => {
  vi.resetModules()
  return import("../../src/config/env.js")
}

describe("environment", () => {
  afterEach(() => vi.unstubAllEnvs())

  it("refuses the example JWT secret in production, where it is public knowledge", async () => {
    vi.stubEnv("JWT_SECRET", "change-me-to-a-long-random-string-at-least-32-chars")
    vi.stubEnv("NODE_ENV", "development")
    await expect(load()).resolves.toBeDefined()
    vi.stubEnv("NODE_ENV", "production")
    await expect(load()).rejects.toThrow("example value")
  })

  it("accepts a real secret in production", async () => {
    vi.stubEnv("NODE_ENV", "production")
    expect((await load()).isProd).toBe(true)
  })
})
