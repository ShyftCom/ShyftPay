import { defineConfig } from "vitest/config";
import { fileURLToPath } from "node:url";
export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { env: { PG_PATH: "memory://" }, testTimeout: 60000, hookTimeout: 60000, setupFiles: ["tests/setup.ts"], fileParallelism: !process.env.TEST_DATABASE_URL ? true : true },
});
