import { prepareHealthBooks } from "../web/scripts/prepareHealthBooks.mjs";
import { spawn } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import { connect } from "node:net";
import path from "node:path";
import {
  root,
  applyLocalMigrations,
  checkPort,
  startWrangler,
} from "./wrangler.mjs";

const LOCAL_ARTIFACTS_ORIGIN = "http://127.0.0.1:4900";
const host = process.env.HOST || "127.0.0.1";

function localHostBuilt() {
  try {
    const lock = JSON.parse(
      readFileSync(path.join(root, "open-artifacts-host.lock.json"), "utf8"),
    );
    const source = path.join(root, ".cache/open-artifacts-host", lock.commit);
    return (
      existsSync(path.join(source, "packages/host/src/node/main.ts")) &&
      existsSync(path.join(source, "dist/daemon/shell/index.html"))
    );
  } catch {
    return false;
  }
}

function listening(address, port) {
  return new Promise((resolve) => {
    const socket = connect({ host: address, port });
    let settled = false;
    const done = (value) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(value);
    };
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.setTimeout(400, () => done(false));
  });
}

async function waitListening(address, port, timeoutMs = 8000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await listening(address, port)) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

await checkPort(host, 5178);
await checkPort(host, 8792);
await mkdir(path.join(root, "web/dist"), { recursive: true });
await prepareHealthBooks();
await applyLocalMigrations();

const children = [];
let stopping = false;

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

function stop(code = 0) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  signalChildren("SIGTERM");
  setTimeout(() => {
    signalChildren("SIGKILL");
  }, 2000).unref();
}

function watch(child) {
  children.push(child);
  child.on("error", (error) => {
    console.error(error.message);
    stop(1);
  });
  child.on("exit", (code) => {
    if (!stopping) stop(code || 0);
  });
}

// The artifact editors are a separate upstream Node process. Reuse a Host
// that is already listening; otherwise start the built local copy with dev.
const configuredOrigin = process.env.OPEN_ARTIFACTS_ORIGIN?.trim();
const useLocalHost =
  !configuredOrigin || configuredOrigin === LOCAL_ARTIFACTS_ORIGIN;
const built = localHostBuilt();
const localListening = await listening("127.0.0.1", 4900);
if (useLocalHost && built && !localListening) {
  watch(
    spawn(
      process.execPath,
      [path.join(root, "scripts/open-artifacts-host.mjs"), "serve"],
      {
        cwd: root,
        env: process.env,
        stdio: "inherit",
        detached: process.platform !== "win32",
      },
    ),
  );
  if (!(await waitListening("127.0.0.1", 4900)))
    console.error(
      "Open Artifacts Host 未在 4900 就绪，作品服务可能暂时不可用。",
    );
}
if (useLocalHost && (built || localListening))
  process.env.OPEN_ARTIFACTS_ORIGIN = LOCAL_ARTIFACTS_ORIGIN;
if (useLocalHost && !process.env.OPEN_ARTIFACTS_PUBLIC_ORIGIN)
  process.env.OPEN_ARTIFACTS_PUBLIC_ORIGIN =
    process.env.OA_APP_ORIGIN || "http://127.0.0.1:5178";
if (useLocalHost && !process.env.OPEN_ARTIFACTS_MCP_TOKEN) {
  const dataDir =
    process.env.OA_DATA_DIR ||
    path.join(root, ".cache/open-artifacts-host/data");
  try {
    const stored = JSON.parse(
      await readFile(path.join(dataDir, "four-plans-mcp-token.json"), "utf8"),
    );
    if (typeof stored.accessToken === "string" && stored.accessToken)
      process.env.OPEN_ARTIFACTS_MCP_TOKEN = stored.accessToken;
  } catch {
    // No internal token: a configured OAuth MCP entry or the sign-in page still applies.
  }
}
if (useLocalHost && !process.env.OPEN_ARTIFACTS_OWNER_KEY) {
  const dataDir =
    process.env.OA_DATA_DIR ||
    path.join(root, ".cache/open-artifacts-host/data");
  try {
    const ownerKey = (
      await readFile(path.join(dataDir, "four-plans-owner-key"), "utf8")
    ).trim();
    if (ownerKey.length >= 24) process.env.OPEN_ARTIFACTS_OWNER_KEY = ownerKey;
  } catch {
    // No owner key file: fall back to the Host sign-in flow.
  }
}
if (!process.env.OPEN_ARTIFACTS_ORIGIN)
  console.error(
    "提示: 作品服务尚未准备。运行 node scripts/open-artifacts-host.mjs setup 后，pnpm dev 会自动启动 Host。",
  );

if (!stopping) {
  watch(startWrangler(host, 8792, process.platform !== "win32"));
  watch(
    spawn("pnpm", ["--dir", "web", "dev"], {
      cwd: root,
      env: { ...process.env, HOST: host },
      stdio: "inherit",
      detached: process.platform !== "win32",
    }),
  );
}

process.on("SIGINT", () => stop());
process.on("SIGTERM", () => stop());
