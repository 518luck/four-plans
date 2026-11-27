import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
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
