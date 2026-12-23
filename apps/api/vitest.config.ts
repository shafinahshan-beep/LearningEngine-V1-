import { defineConfig } from "vitest/config"

export default defineConfig({
  // Test against the course generator's source, so it needs no build first.
  ssr: { resolve: { conditions: ["source"] } },
  test: {
    environment: "node",
    setupFiles: ["tests/setup.ts"],
    // Integration tests share one test database, so run files one at a time.
    fileParallelism: false,
    testTimeout: 15_000,
  },
})
