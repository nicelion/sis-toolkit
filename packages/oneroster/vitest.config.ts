import { defineConfig } from "vitest/config";

export default defineConfig(({ mode }) => ({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    env: { STRICT_CONFORMANCE: String(mode === "conformance") }
  }
}));
