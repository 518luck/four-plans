// Wrangler supplies text and compiled WebAssembly modules. Mirror those imports
// when a Node unit test loads the same bundle outside workerd.
import { registerHooks } from "node:module";
const hooks = registerHooks({
  load(url, context, next) {
    if (url.endsWith(".md"))
      return {
        shortCircuit: true,
        format: "module",
        source:
          'import {readFileSync} from "node:fs"; export default readFileSync(new URL(import.meta.url), "utf8");',
      };
    if (!url.endsWith(".wasm")) return next(url, context);
    return {
      shortCircuit: true,
      format: "module",
      source:
        'import {readFileSync} from "node:fs"; export default new WebAssembly.Module(readFileSync(new URL(import.meta.url)));',
    };
  },
});
const bundle = await import("../.wrangler/test-worker/index.js").finally(() =>
  hooks.deregister(),
);
export const ChatHost = bundle.ChatRuns;

// Mirrors the synchronous DO storage API for tests using Node's in-memory SQLite.
export function memoryKv() {
  const entries = new Map();
  return {
    get(key) {
      return structuredClone(entries.get(key));
    },
    put(key, value) {
      entries.set(key, structuredClone(value));
    },
    delete(key) {
      return entries.delete(key);
    },
    list({ prefix }) {
      return structuredClone(
        [...entries].filter(([key]) => key.startsWith(prefix)),
      );
    },
  };
}
export default bundle.default;
