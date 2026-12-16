import { prepareHealthBooks } from "../web/scripts/prepareHealthBooks.mjs";
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  root,
  applyLocalMigrations,
  wranglerDevArgs,
  wranglerDevEnv,
} from "./wrangler.mjs";

if (!existsSync(path.join(root, "web/dist/index.html"))) {
  console.error("请先运行 pnpm build，再启动。");
  process.exit(1);
}

const host = process.env.HOST || "127.0.0.1";
const port = process.env.PORT || "8792";

await prepareHealthBooks();
await applyLocalMigrations();

const child = spawn("pnpm", wranglerDevArgs(host, port), {
  cwd: root,
  stdio: "inherit",
  env: wranglerDevEnv(),
});

child.on("error", (error) => {
  console.error(error.message);
  process.exit(1);
});
child.on("exit", (code) => process.exit(code || 0));

process.on("SIGINT", () => child.kill("SIGINT"));
process.on("SIGTERM", () => child.kill("SIGTERM"));
