import { prepareHealthBooks } from "../web/scripts/prepareHealthBooks.mjs";
import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import {
  root,
  applyLocalMigrations,
  wranglerDevArgs,
  wranglerDevEnv,
} from "./wrangler.mjs";

const host = process.env.HOST || "127.0.0.1";

await mkdir(path.join(root, "web/dist"), { recursive: true });
await prepareHealthBooks();
await applyLocalMigrations();

const children = [
  spawn("pnpm", wranglerDevArgs(host, 8792), {
    cwd: root,
    env: wranglerDevEnv(),
    stdio: "inherit",
    detached: process.platform !== "win32",
  }),
  spawn("pnpm", ["--dir", "web", "dev"], {
    cwd: root,
    env: { ...process.env, HOST: host },
    stdio: "inherit",
    detached: process.platform !== "win32",
  }),
];

function signalChildren(signal) {
  for (const child of children) {
    if (!child.pid) continue;
    try {
      if (process.platform === "win32") child.kill(signal);
      else process.kill(-child.pid, signal);
    } catch (error) {
      if (error.code !== "ESRCH") console.error(error.message);
    }
  }
}

let stopping = false;
function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  signalChildren("SIGTERM");
  setTimeout(() => {
    signalChildren("SIGKILL");
    process.exit(code);
  }, 2000).unref();
}

for (const child of children) {
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopping) stop(code || 0);
  });
}

process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
