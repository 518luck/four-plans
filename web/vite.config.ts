import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import react from "@vitejs/plugin-react";
import { browserLogs } from "./scripts/browserLogs.ts";
import { chatExtensionSource } from "./scripts/chatExtensionSource.ts";

const testing = !!process.env.VITEST;
// When the local Host is configured, its app-origin paths share the portal
// origin. Without it the entries stay absent and normal routing applies.
const openArtifacts = process.env.OPEN_ARTIFACTS_ORIGIN;

export default defineConfig({
  // Vitest 测试使用独立缓存目录，避免与开发服务器共享预构建状态。
  cacheDir: testing ? ".cache/vite-test" : ".cache/vite",
  // DSH 的 TSX 源码在 node_modules 内，开发时需显式预构建它引用的 CommonJS 模块。
  optimizeDeps: testing
    ? { noDiscovery: true }
    : { include: ["use-sync-external-store/shim/with-selector"] },
  define: { __CHAT_EXTENSION_SOURCE__: chatExtensionSource },
  plugins: [
    !testing && browserLogs(),
    react(),
    tailwindcss(),
    viteStaticCopy({
      targets: [
        {
          src: "node_modules/pdfjs-dist/build/{pdf,pdf.worker}.min.mjs",
          dest: "pdfjs",
          rename: { stripBase: true },
        },
        {
          src: "node_modules/pdfjs-dist/{cmaps,standard_fonts,wasm}/*",
          dest: "pdfjs",
          rename: { stripBase: 2 },
        },
      ],
    }),
  ],
  build: {
    rolldownOptions: {
      output: {
        // 合并散落在多个页面间的图标和基础控件，保留按功能加载的大模块。
        codeSplitting: {
          groups: [
            {
              name: "react",
              test: /node_modules\/(react|react-dom|scheduler)\//,
            },
            {
              name: "ui",
              test: /node_modules\/(@base-ui|@floating-ui|lucide-react)\//,
              minShareCount: 3,
            },
            {
              name: "motion",
              test: /node_modules\/(motion|motion-dom|motion-utils|framer-motion|@animateicons)\//,
              minShareCount: 2,
            },
            {
              name: "common",
              test: /\/shared\/|\/src\/(components\/ui\/|(api|icons|LazySection|PageLoading)\.tsx?$)/,
              minShareCount: 3,
            },
          ],
        },
      },
    },
  },
  resolve: {
    alias: {
      "@": fileURLToPath(new URL("./src", import.meta.url)),
      "@deepseek-ai/dsh-client-ui-primitives/client": fileURLToPath(
        new URL("./src/chatDock/primitives.ts", import.meta.url),
      ),
      // DSH's prebuilt /client entry registers with its own browser module loader.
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
          fileURLToPath(
            new URL(
              `./node_modules/@deepseek-ai/dsh-${name}/src/client/index.ts`,
              import.meta.url,
            ),
          ),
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
  server: {
    // 自定义 deny 会替换 Vite 的默认值，保留默认限制并禁止读取本地日志。
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem,key,p12,pfx,cer,der}",
        ".npmrc",
        ".yarnrc.yml",
        "**/.git/**",
        "**/.logs/**",
      ],
    },
    host: process.env.HOST || "127.0.0.1",
    proxy: {
      ...(openArtifacts
        ? {
            "^/(?:oauth/authorize|(?:a|auth|_open-artifacts)/)": {
              target: "http://127.0.0.1:8792",
              changeOrigin: false,
            },
          }
        : {}),
      "^/api(?:[/?]|$)": {
        target: "http://127.0.0.1:8792",
        changeOrigin: false,
        ws: true,
      },
    },
  },
});
