import { defineConfig } from "vitest/config";
import path from "node:path";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // 整合測試用 PGlite（WASM 版 PostgreSQL），一個檔案一個資料庫，各自建立
    testTimeout: 30_000,
    env: { AUTH_SECRET: "test-secret" },
    hookTimeout: 60_000,
  },
  resolve: {
    alias: {
      "@": path.resolve(import.meta.dirname),
      "server-only": path.resolve(import.meta.dirname, "tests/stubs/empty.ts"),
    },
  },
});
