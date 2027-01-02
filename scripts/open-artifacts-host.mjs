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
  if (!env.OA_SIGNUP?.trim()) env.OA_SIGNUP = "open";
  mkdirSync(env.OA_DATA_DIR, { recursive: true });
  const ssoSecretFile = path.join(env.OA_DATA_DIR, "four-plans-sso-secret");
  let ssoSecret = env.OPEN_ARTIFACTS_SSO_SECRET?.trim();
  if (!ssoSecret) {
    try {
      const saved = (await readFile(ssoSecretFile, "utf8")).trim();
      if (saved.length >= 24) ssoSecret = saved;
    } catch {
      // No saved secret yet.
    }
    if (!ssoSecret) {
      ssoSecret = randomBytes(32).toString("base64url");
      await writeFile(ssoSecretFile, ssoSecret + "\n", { mode: 0o600 });
      await chmod(ssoSecretFile, 0o600);
      console.log("Generated the host SSO shared secret file.");
    }
  }
  env.OPEN_ARTIFACTS_SSO_SECRET = ssoSecret;

  // Sign every portal user in with their own Host account via the trusted SSO
  // plugin. Keep any operator-provided plugins.
  let plugins = [];
  if (env.OA_PLUGINS) {
    try {
      plugins = JSON.parse(env.OA_PLUGINS);
    } catch {
      plugins = [];
    }
  } else if (env.OA_PLUGINS_FILE) {
    try {
      plugins = JSON.parse(await readFile(env.OA_PLUGINS_FILE, "utf8"));
    } catch {
      plugins = [];
    }
  }
  if (!Array.isArray(plugins)) plugins = [];
  const ssoPlugin = path.join(root, "scripts/open-artifacts-sso-plugin.mjs");
  if (!plugins.some((entry) => entry?.use === ssoPlugin))
    plugins.push({
      use: ssoPlugin,
      config: { secret: { env: "OPEN_ARTIFACTS_SSO_SECRET" } },
    });
  env.OA_PLUGINS = JSON.stringify(plugins);

  // Pre-register the portal's OAuth client; the Worker approves it server-side
  // as each portal user when it needs an MCP token.
  let clients = [];
  if (env.OA_OAUTH_CLIENTS) {
    try {
      clients = JSON.parse(env.OA_OAUTH_CLIENTS);
    } catch {
      clients = [];
    }
  }
  if (!Array.isArray(clients)) clients = [];
  const redirectUri =
    appOrigin.replace(/\/+$/, "") + "/api/open-artifacts/oauth-callback";
  if (!clients.some((client) => client?.client_id === "four-plans-portal"))
    clients.push({
      client_id: "four-plans-portal",
      client_name: "Four Plans",
      redirect_uris: [redirectUri],
    });
  env.OA_OAUTH_CLIENTS = JSON.stringify(clients);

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
