import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { rootCertificates } from "node:tls";
import path from "node:path";
import { fileURLToPath } from "node:url";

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
  ];
  if (
    spawnSync("docker", ["info"], { stdio: "ignore", timeout: 5000 }).status ===
    0
  ) {
    args.push("--env", "sandbox");
  } else {
    console.log(
      "Docker 未运行，技能仅支持读取。启动 Docker 并重启本地服务可执行技能。",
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
