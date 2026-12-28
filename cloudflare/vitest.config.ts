import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const web = (path) => fileURLToPath(new URL("../web/" + path, import.meta.url));
const clientPlugin = (name) =>
  web(`node_modules/@deepseek-ai/dsh-${name}/src/client/index.ts`);

export default defineConfig({
  resolve: {
    alias: {
      "@": web("src"),
      "@deepseek-ai/dsh-client-ui-primitives/client": web(
        "src/chatDock/primitives.ts",
      ),
      ...Object.fromEntries(
        [
          "client-ui-slots",
          "client-ui-dockkit",
          "client-connection",
          "typert-registry",
          "api-gateway",
          "client-file-upload",
          "api-session-controller",
        ].map((name) => [
          `@deepseek-ai/dsh-${name}/client`,
          clientPlugin(name),
        ]),
      ),
    },
  },
  ssr: {
    noExternal: [
      "@deepseek-ai/dsh-client-ui-dockkit",
      "@deepseek-ai/dsh-client-ui-sidebar-right",
      "@deepseek-ai/dsh-client-ui-primitives",
    ],
  },
  test: {
    environment: "node",
    include: ["test/**/*.test.mjs"],
    clearMocks: true,
    restoreMocks: true,
    pool: "forks",
    // Limit parallel Miniflare/WebSocket instances so the short route-test
    // timeouts stay reliable while keeping the full suite within CI timeouts.
    maxWorkers: 3,
    testTimeout: 180_000,
    hookTimeout: 60_000,
    // The built Worker bundle is loaded by Node itself so node-worker.mjs can
    // compile its `.wasm` imports with registerHooks instead of Vite's wasm loader.
    server: { deps: { external: [/\.wrangler\/test-worker/] } },
  },
});
