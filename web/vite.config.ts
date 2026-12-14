import { fileURLToPath } from "node:url";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { viteStaticCopy } from "vite-plugin-static-copy";
import react from "@vitejs/plugin-react";

export default defineConfig({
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
  resolve: {
    alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) },
  },
  server: {
    host: process.env.HOST || "127.0.0.1",
    proxy: { "/api": { target: "http://127.0.0.1:8792", changeOrigin: false } },
  },
});
