import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { appendFile, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  healthBooksDirectory,
  prepareHealthBooks,
} from "./prepareHealthBooks.mjs";

// 公开仓库的 PR 可以读取默认分支缓存，Actions 只保存带认证的密文。
export async function cacheHealthBooks(
  secret,
  directory = healthBooksDirectory,
) {
  if (!secret) {
    console.warn("未设置 HEALTH_BOOKS_CACHE_KEY，跳过跨部署缓存");
    await prepareHealthBooks(directory);
    return false;
  }
  if (!/^[0-9a-f]{64}$/i.test(secret))
    throw new Error(
      "HEALTH_BOOKS_CACHE_KEY 应为 32 字节随机密钥的十六进制编码",
    );
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(secret, "hex"),
    "AES-GCM",
    false,
    ["encrypt", "decrypt"],
  );
  const file = join(directory, "books.json");
  const cache = join(directory, "books.enc");
  let restored = false;
  if (!existsSync(file) && existsSync(cache)) {
    const data = await readFile(cache);
    const plain = await crypto.subtle
      .decrypt(
        { name: "AES-GCM", iv: data.subarray(0, 12) },
        key,
        data.subarray(12),
      )
      .catch(() => {
        console.warn("健康书库缓存校验失败，将重新准备书库");
      });
    if (plain) {
      await writeFile(file, new Uint8Array(plain));
      restored = true;
    }
  }

  const changed = await prepareHealthBooks(directory);
  if (restored && !changed) {
    console.log("已从加密缓存恢复完整健康书库，无需下载");
    return false;
  }
  const iv = randomBytes(12);
  const encrypted = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    await readFile(file),
  );
  await writeFile(cache, Buffer.concat([iv, new Uint8Array(encrypted)]));
  console.log("健康书库已备齐，已生成新的加密缓存");
  return true;
}

if (import.meta.main) {
  const updated = await cacheHealthBooks(process.env.HEALTH_BOOKS_CACHE_KEY);
  if (updated && process.env.GITHUB_OUTPUT)
    await appendFile(process.env.GITHUB_OUTPUT, "updated=true\n");
}
