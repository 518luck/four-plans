import { fileURLToPath } from "node:url";
import { defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config.ts";

export default defineConfig(
  mergeConfig(
    viteConfig,
    defineConfig({
      root: fileURLToPath(new URL(".", import.meta.url)),
      test: {
        environment: "happy-dom",
        include: ["test/**/*.test.mjs"],
        setupFiles: ["./test/vitest-setup.mjs"],
        clearMocks: true,
        restoreMocks: true,
        pool: "forks",
        testTimeout: 60_000,
        hookTimeout: 30_000,
      },
    }),
  ),
);
