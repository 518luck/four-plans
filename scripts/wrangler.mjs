import { createServer } from "node:net";
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { rootCertificates } from "node:tls";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { captureWorkerLogs } from "./localLogs.mjs";

export const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

export async function applyLocalMigrations() {
  await new Promise((resolve, reject) => {
    const migrate = spawn(
      "pnpm",
      [
        "--dir",
        "cloudflare",
        "exec",
        "wrangler",
        "d1",
        "migrations",
        "apply",
        "DB",
        "--local",
      ],
      { cwd: root, env: process.env, stdio: ["ignore", "inherit", "inherit"] },
    );
    migrate.on("error", reject);
    migrate.on("exit", (code) =>
      code === 0 ? resolve() : reject(new Error(`D1 migration exited ${code}`)),
    );
  });
}

export function checkPort(host, port) {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", (error) =>
      reject(
        error.code === "EADDRINUSE"
          ? new Error(
              `${host}:${port} 已被占用，请先核实已有服务是否适合复用。`,
            )
          : error,
      ),
    );
    server.listen({ host, port: Number(port) }, () => server.close(resolve));
  });
}

export function startWrangler(host, port, detached = false) {
  const child = spawn("pnpm", wranglerDevArgs(host, port), {
    cwd: root,
    env: wranglerDevEnv(),
    stdio: ["inherit", "pipe", "inherit"],
    detached,
  });
  captureWorkerLogs(child.stdout);
  child.stdout.pipe(process.stdout, { end: false });
  return child;
}

export function wranglerDevArgs(host, port) {
  const args = [
    "--dir",
    "cloudflare",
    "exec",
    "wrangler",
    "dev",
    "--ip",
    host,
    "--port",
    String(port),
    "--define",
    "FOUR_PLANS_LOCAL_LOG:true",
  ];
  if (process.env.OPEN_ARTIFACTS_ORIGIN) {
    args.push(
      "--var",
      `OPEN_ARTIFACTS_ORIGIN:${process.env.OPEN_ARTIFACTS_ORIGIN}`,
    );
  }
  if (process.env.OPEN_ARTIFACTS_MCP_TOKEN) {
    args.push(
      "--var",
      `OPEN_ARTIFACTS_MCP_TOKEN:${process.env.OPEN_ARTIFACTS_MCP_TOKEN}`,
    );
  }
  if (process.env.OPEN_ARTIFACTS_PUBLIC_ORIGIN) {
    args.push(
      "--var",
      `OPEN_ARTIFACTS_PUBLIC_ORIGIN:${process.env.OPEN_ARTIFACTS_PUBLIC_ORIGIN}`,
    );
  }
  if (process.env.OPEN_ARTIFACTS_OWNER_KEY) {
    args.push(
      "--var",
      `OPEN_ARTIFACTS_OWNER_KEY:${process.env.OPEN_ARTIFACTS_OWNER_KEY}`,
    );
  }
  const hasDevVars = existsSync(path.join(root, "cloudflare/.dev.vars"));
  if (process.env.BOOTSTRAP_TOKEN) {
    args.push("--var", `BOOTSTRAP_TOKEN:${process.env.BOOTSTRAP_TOKEN}`);
  } else if (!hasDevVars) {
    args.push("--var", "BOOTSTRAP_TOKEN:local-dev-key");
    console.log(
      "提示: 未检测到 cloudflare/.dev.vars，本地初始化密钥默认使用 local-dev-key",
    );
  }
  return args;
}

// macOS 的本地 workerd 可能缺少 Cochrane 使用的 DigiCert G5 根证书。
// 使用当前 Node 自带的受信任根，不修改系统或用户设置。
export function wranglerDevEnv() {
  if (process.platform !== "darwin" || process.env.NODE_EXTRA_CA_CERTS)
    return process.env;
  const directory = path.join(root, "cloudflare/.wrangler");
  mkdirSync(directory, { recursive: true });
  const file = path.join(directory, "node-roots.pem");
  writeFileSync(file, rootCertificates.join("\n"));
  return { ...process.env, NODE_EXTRA_CA_CERTS: file };
}
