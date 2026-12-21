import { resolve } from "node:path";
import { after } from "node:test";
import { createServer } from "vite";

// Node isolates test files. Share the SSR loader within a file.
let server;
export async function loadSsrModule(path) {
  server ??= createServer({
    root: resolve(import.meta.dirname, ".."),
    server: { middlewareMode: true, ws: false, watch: null },
  });
  return (await server).ssrLoadModule(path);
}

after(async () => (await server)?.close());
