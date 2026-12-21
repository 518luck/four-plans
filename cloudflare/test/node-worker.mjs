// Wrangler supplies compiled WebAssembly modules. Mirror that import shape
// when a Node unit test loads the same bundle outside workerd.
import { registerHooks } from "node:module";
const hooks = registerHooks({
  load(url, context, next) {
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
export const ChatRuns = bundle.ChatRuns;
export default bundle.default;
