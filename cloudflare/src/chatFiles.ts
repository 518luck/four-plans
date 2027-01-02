import { Buffer } from "node:buffer";
import type { DB, Env } from "./http";

export type FileRef = { object_key: string | null };

// R2 and SQL don't share a transaction. Queue the key before uploading it.
// Publication removes it from GC in the same SQL transaction as the reference.
export async function storeFile(
  db: Pick<DB, "prepare">,
  bucket: R2Bucket,
  kind: string,
  data: Uint8Array,
) {
  const key = kind + "/" + crypto.randomUUID();
  await db
    .prepare("INSERT INTO chat_file_gc VALUES(?,unixepoch()+86400)")
    .bind(key)
    .run();
  await bucket.put(key, data);
  return key;
}

export async function fileBytes(bucket: R2Bucket, key: string) {
  const file = await bucket.get(key);
  if (!file) throw new Error("文件存储中缺少对象");
  return new Uint8Array(await file.arrayBuffer());
}

export async function withBase64<T extends { data: string }>(
  bucket: R2Bucket,
  row: T & FileRef,
) {
  const { object_key, ...file } = row;
  if (object_key) file.data = (await fileBytes(bucket, object_key)).toBase64();
  return file;
}

export async function sweepFiles(db: DB, bucket: R2Bucket) {
  const { results } = await db
    .prepare(
      "SELECT object_key FROM chat_file_gc WHERE due<=unixepoch() ORDER BY due LIMIT 80",
    )
    .all<{ object_key: string }>();
  if (!results.length) return;
  const keys = results.map((r) => r.object_key);
  await bucket.delete(keys);
  await db
    .prepare(
      "DELETE FROM chat_file_gc WHERE object_key IN (" +
        keys.map(() => "?").join(",") +
        ")",
    )
    .bind(...keys)
    .run();
}

// Import small batches, never removing the source until a round-trip succeeds.
// Compare the source again at commit in case an edit raced the R2 write.
export async function maintainFiles(
  { DB: db, FILES: bucket, CHAT_RUNS }: Env,
  onStage?: (stage: "sweep" | "host_migrate" | "table_migrate") => void,
) {
  onStage?.("sweep");
  await sweepFiles(db, bucket);
  onStage?.("host_migrate");
  const response = await CHAT_RUNS.getByName("user:1").fetch(
    "https://internal/maintain-files",
    { method: "POST" },
  );
  if (!response.ok) throw new Error("迁移附件原件失败");
  onStage?.("table_migrate");
  for (const table of [
    "attachments",
    "attachment_images",
    "docs",
    "doc_images",
    "doc_versions",
    "artifacts",
    "artifact_versions",
    "skill_files",
  ]) {
    const text = table === "attachments";
    const binary = table === "artifacts" || table === "artifact_versions";
    const column = text
      ? "content"
      : table === "skill_files"
        ? "base64"
        : "data";
    const row = await db
      .prepare(
        `SELECT rowid AS id, ${column} AS payload FROM ai_chat_${table} WHERE object_key IS NULL LIMIT 1`,
      )
      .first<{ id: number; payload: string | number[] }>();
    if (!row) continue;
    const bytes =
      typeof row.payload === "string"
        ? Buffer.from(row.payload, text ? "utf8" : "base64")
        : Buffer.from(row.payload);
    const key = await storeFile(db, bucket, table, bytes);
    if (!bytes.equals(await fileBytes(bucket, key)))
      throw new Error("迁移文件校验失败");
    await db
      .prepare(
        `UPDATE ai_chat_${table} SET object_key=?,${table === "artifacts" ? "byte_size=length(data)," : ""}${column}=${binary ? "X''" : "''"} WHERE rowid=? AND object_key IS NULL AND ${column}=?`,
      )
      .bind(key, row.id, binary ? bytes : row.payload)
      .run();
  }
}
