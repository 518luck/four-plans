import { prepareHealthBooks } from "../web/scripts/prepareHealthBooks.mjs";
import { existsSync } from "node:fs";
import path from "node:path";
import {
  root,
  applyLocalMigrations,
  checkPort,
  startWrangler,
} from "./wrangler.mjs";

if (!existsSync(path.join(root, "web/dist/index.html"))) {
  console.error("请先运行 pnpm build，再启动。");
  process.exit(1);
}

const host = process.env.HOST || "127.0.0.1";
const port = process.env.PORT || "8792";

await checkPort(host, port);
await prepareHealthBooks();
await applyLocalMigrations();

const child = startWrangler(host, port, process.platform !== "win32");
child.on("error", (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
child.on("exit", (code) => {
  process.exitCode = code || 0;
});

function stop(signal) {
  if (child.exitCode !== null || child.signalCode !== null) return;
  if (process.platform === "win32") child.kill(signal);
  else if (child.pid) process.kill(-child.pid, signal);
}
process.on("SIGINT", () => stop("SIGINT"));
process.on("SIGTERM", () => stop("SIGTERM"));
