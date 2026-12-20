import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import react from "@vitejs/plugin-react";
import { chatExtensionSource } from "./scripts/chatExtensionSource.ts";

export default defineConfig({
  // 其他工作区复用 node_modules 跑测试时，不能替换本地开发服务的依赖缓存。
  cacheDir: ".cache/vite",
  define: { __CHAT_EXTENSION_SOURCE__: chatExtensionSource },
  plugins: [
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
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    host: process.env.HOST || "127.0.0.1",
    proxy: {
      "^/api(?:[/?]|$)": {
        target: "http://127.0.0.1:8792",
        changeOrigin: false,
      },
    },
  },
});
