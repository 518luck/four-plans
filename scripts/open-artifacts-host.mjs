#!/usr/bin/env node
/**
 * Local runner for the pinned Open Artifacts host (openartifactsai/open-artifacts).
 *
 * The upstream checkout stays in `.cache/open-artifacts-host/<commit>` and is
 * verified against `open-artifacts-host.lock.json`; only the upstream license
 * and notice are copied into the repository. `setup` downloads, extracts,
 * installs and builds the pinned source. `serve` starts the full host process
 * with local defaults; production deployments configure the host themselves.
 */
import { execFileSync, spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
} from "node:fs";
import path from "node:path";
import { chmod, readFile, writeFile } from "node:fs/promises";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import { ensureOpenArtifactsMcpToken } from "./open-artifacts-mcp-token.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lock = JSON.parse(
  readFileSync(path.join(root, "open-artifacts-host.lock.json"), "utf8"),
);
const cache = path.join(root, ".cache/open-artifacts-host");
const source = path.join(cache, lock.commit);
const archive = path.join(cache, `${lock.commit}.tar.gz`);

function digest(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

async function verifyArchive() {
  if (!existsSync(archive)) return false;
  const actual = digest(archive);
  if (actual !== lock.sha256) {
    throw new Error(
      `${archive} 校验值不符：期望 ${lock.sha256}，实际 ${actual}。已保留文件，请检查后重试。`,
    );
  }
  return true;
}

async function download() {
  mkdirSync(cache, { recursive: true });
  console.log(`下载 Open Artifacts ${lock.commit.slice(0, 12)}…`);
  const response = await fetch(lock.tarball);
  if (!response.ok || !response.body) {
    throw new Error(`下载失败：HTTP ${response.status} ${lock.tarball}`);
  }
  const temporary = `${archive}.download`;
  await pipeline(Readable.fromWeb(response.body), createWriteStream(temporary));
  const actual = digest(temporary);
  if (actual !== lock.sha256) {
    rmSync(temporary, { force: true });
    throw new Error(
      `下载文件校验值不符：期望 ${lock.sha256}，实际 ${actual}。`,
    );
  }
  renameSync(temporary, archive);
}

function built() {
  return (
    existsSync(path.join(source, "dist/daemon/shell/index.html")) &&
    existsSync(
      path.join(source, "artifact-types/sheets/scripts/shell/index.html"),
    ) &&
    ["shell", "editors/slides", "editors/design", "editors/sheets"].every(
      (folder) =>
        existsSync(path.join(source, "dist/server", folder, "index.html")),
    ) &&
    existsSync(path.join(source, "dist/server/sheets.wasm"))
  );
}

async function setup() {
  if (!existsSync(source)) {
    if (!(await verifyArchive())) await download();
    const temporary = `${source}.extract`;
    rmSync(temporary, { recursive: true, force: true });
    mkdirSync(temporary, { recursive: true });
    execFileSync(
      "tar",
      ["-xzf", archive, "-C", temporary, "--strip-components=1"],
      { stdio: "inherit" },
    );
    if (!existsSync(path.join(temporary, "packages/host/src/node/main.ts"))) {
      rmSync(temporary, { recursive: true, force: true });
      throw new Error("解压后的源码缺少 Host 入口，已清理临时目录。");
    }
    renameSync(temporary, source);
  }
  if (!built()) {
    console.log("安装并构建 Open Artifacts Host（仅首次需要）…");
    execFileSync("npm", ["ci", "--no-audit", "--no-fund"], {
      cwd: source,
      stdio: "inherit",
    });
    execFileSync("npm", ["run", "build"], { cwd: source, stdio: "inherit" });
  }
  console.log(`Open Artifacts Host 源码就绪：${source}`);
}

async function serve() {
  if (!built()) {
    console.error(
      "尚未准备上游源码和构建产物，请先运行：node scripts/open-artifacts-host.mjs setup",
    );
    process.exit(1);
  }
  const appOrigin = process.env.OA_APP_ORIGIN || "http://127.0.0.1:5178";
  const env = {
    ...process.env,
    OA_DATA_DIR: process.env.OA_DATA_DIR || path.join(cache, "data"),
    OA_APP_ORIGIN: appOrigin,
    OA_FRAME_ANCESTORS: process.env.OA_FRAME_ANCESTORS || appOrigin,
    OA_TRUST_PROXY: process.env.OA_TRUST_PROXY || "1",
  };
  if (!env.OA_OWNERS?.trim()) env.OA_OWNERS = "you@example.com";
  mkdirSync(env.OA_DATA_DIR, { recursive: true });
  if (!env.OA_OWNER_KEY) {
    const ownerKeyFile = path.join(env.OA_DATA_DIR, "four-plans-owner-key");
    try {
      const saved = (await readFile(ownerKeyFile, "utf8")).trim();
      if (saved.length >= 24) env.OA_OWNER_KEY = saved;
    } catch {
      // No saved key yet.
    }
    if (!env.OA_OWNER_KEY) {
      env.OA_OWNER_KEY = randomBytes(32).toString("base64url");
      await writeFile(ownerKeyFile, env.OA_OWNER_KEY + "\n", { mode: 0o600 });
      await chmod(ownerKeyFile, 0o600);
      console.log("Generated the internal Host owner key file.");
    }
  }
  try {
    const issued = await ensureOpenArtifactsMcpToken({
      env,
      log: (line) => console.log(line),
    });
    if (issued) console.log(`内部 MCP 令牌就绪：${issued.tokenId}`);
  } catch (error) {
    console.error(
      `内部 MCP 令牌准备失败：${error instanceof Error ? error.message : error}`,
    );
  }
  const child = spawn(
    process.execPath,
    [path.join(source, "packages/host/src/node/main.ts"), "serve"],
    { cwd: source, env, stdio: "inherit" },
  );
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => child.kill(signal));
  }
  child.on("exit", (code, signal) => {
    process.exitCode = code ?? (signal ? 1 : 0);
  });
}

const command = process.argv[2] || "serve";
try {
  if (command === "setup") await setup();
  else if (command === "serve") await serve();
  else if (command === "print-source") console.log(source);
  else {
    console.error(
      "用法：node scripts/open-artifacts-host.mjs setup|serve|print-source",
    );
    process.exit(1);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
}
