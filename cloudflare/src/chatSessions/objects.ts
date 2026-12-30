import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import { AttachmentError } from "@deepseek-ai/dsh-attachment";
import type { Config } from "@deepseek-ai/dsh-attachment-local";
import type { UserMessage } from "@deepseek-ai/dsh-llm";
import type { SessionEvent } from "@deepseek-ai/dsh-session";

type StorageIO = NonNullable<Config["io"]>;
const chunkSize = 64 * 1024;

// One object per digest, shared across file names and across sessions of
// the same account. A variant is owned by its normalized source digest.
export class AttachmentObjects implements StorageIO {
  private readonly sql: SqlStorage;
  constructor(
    private readonly storage: DurableObjectStorage,
    private readonly bucket: R2Bucket,
  ) {
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS dsh_objects(
      key TEXT PRIMARY KEY, owner TEXT NOT NULL, bytes INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS dsh_object_owner ON dsh_objects(owner);
    CREATE TABLE IF NOT EXISTS dsh_chunks(
      key TEXT NOT NULL, seq INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(key,seq)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS dsh_r2(key TEXT PRIMARY KEY, object_key TEXT NOT NULL UNIQUE);
    CREATE TABLE IF NOT EXISTS dsh_r2_gc(object_key TEXT PRIMARY KEY, due INTEGER NOT NULL);
    CREATE TRIGGER IF NOT EXISTS dsh_release AFTER DELETE ON dsh_objects BEGIN
      INSERT OR IGNORE INTO dsh_r2_gc SELECT object_key,0 FROM dsh_r2 WHERE key=OLD.key;
      DELETE FROM dsh_r2 WHERE key=OLD.key;
    END;
    CREATE TABLE IF NOT EXISTS dsh_file_names(
      key TEXT NOT NULL, name TEXT NOT NULL, PRIMARY KEY(key,name)
    ) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS dsh_attachment_refs(
      session TEXT NOT NULL, owner TEXT NOT NULL, PRIMARY KEY(session,owner)
    ) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS dsh_ref_owner ON dsh_attachment_refs(owner);
    DELETE FROM dsh_chunks WHERE key GLOB 'pending:*';`);
    // On a cold start no upload is still running. A stopped Agent may not
    // have released its pins, including pins on already published objects.
    const abandoned = this.sql
      .exec<{ session: string }>(
        "SELECT DISTINCT session FROM dsh_attachment_refs WHERE session GLOB 'pending:*'",
      )
      .toArray();
    for (const { session } of abandoned)
      storage.transactionSync(() => this.remove(session));
  }

  private insert(key: string, seq: number, data: Uint8Array) {
    this.sql.exec(
      "INSERT INTO dsh_chunks VALUES(?,?,?)",
      key,
      seq,
      new Uint8Array(data).buffer,
    );
  }

  // Equivalent of the upstream hard links. Different names can share the
  // same bytes, but a reference cannot invent a name that was never saved.
  private alias(key: string, name: string) {
    this.sql.exec(
      "INSERT OR IGNORE INTO dsh_file_names VALUES(?,?)",
      key,
      name,
    );
  }

  async put(
    key: string,
    data: Uint8Array,
    owner = "sha256:" + key,
    name?: string,
  ) {
    const variant = key.startsWith("sha256:");
    if (!variant && this.has(key)) {
      const hash = createHash("sha256");
      for await (const chunk of this.chunks(key)) hash.update(chunk);
      if (hash.digest("hex") !== key)
        throw new AttachmentError("已有附件摘要不一致", "ATTACHMENT_CORRUPT");
      if (this.has(key)) {
        if (name !== undefined) this.alias(key, name);
        return;
      }
    }
    const object = await this.upload(data);
    this.storage.transactionSync(() => {
      if (name !== undefined) this.alias(key, name);
      if (variant) {
        this.sql.exec("DELETE FROM dsh_chunks WHERE key=?", key);
        this.sql.exec("DELETE FROM dsh_objects WHERE key=?", key);
      } else if (this.has(key)) return;
      this.sql.exec(
        "INSERT INTO dsh_objects VALUES(?,?,?)",
        key,
        owner,
        data.length,
      );
      this.publish(key, object);
    });
    await this.storage.sync();
  }

  private has(key: string) {
    return (
      this.sql.exec("SELECT 1 FROM dsh_objects WHERE key=?", key).toArray()
        .length > 0
    );
  }

  private async upload(data: Uint8Array) {
    const object = "originals/" + crypto.randomUUID();
    this.sql.exec("INSERT INTO dsh_r2_gc VALUES(?,unixepoch()+86400)", object);
    await this.bucket.put(object, data);
    return object;
  }

  private publish(key: string, object: string) {
    this.sql.exec("INSERT INTO dsh_r2 VALUES(?,?)", key, object);
    this.sql.exec("DELETE FROM dsh_r2_gc WHERE object_key=?", object);
  }

  async sweep() {
    const stale = this.sql
      .exec<{ object_key: string }>(
        "SELECT object_key FROM dsh_r2_gc WHERE due<=unixepoch() LIMIT 80",
      )
      .toArray();
    if (!stale.length) return;
    await this.bucket.delete(stale.map((r) => r.object_key));
    this.storage.transactionSync(() => {
      for (const row of stale)
        this.sql.exec(
          "DELETE FROM dsh_r2_gc WHERE object_key=?",
          row.object_key,
        );
    });
  }

  async maintain() {
    await this.sweep();
    const rows = this.sql
      .exec<{ key: string; bytes: number }>(
        "SELECT key,bytes FROM dsh_objects WHERE key NOT IN (SELECT key FROM dsh_r2) LIMIT 2",
      )
      .toArray();
    for (const { key, bytes } of rows) {
      if (!this.has(key) || this.objectKey(key)) continue;
      const data = this.collect(key, bytes);
      const object = await this.upload(data);
      const file = await this.bucket.get(object);
      if (
        !file ||
        file.size !== bytes ||
        !Buffer.from(await file.arrayBuffer()).equals(data)
      )
        throw new Error("附件迁移校验失败");
      this.storage.transactionSync(() => {
        if (!this.has(key) || this.objectKey(key)) return;
        this.publish(key, object);
        this.sql.exec("DELETE FROM dsh_chunks WHERE key=?", key);
      });
    }
  }

  private objectKey(key: string) {
    return this.sql
      .exec<{ object_key: string }>(
        "SELECT object_key FROM dsh_r2 WHERE key=?",
        key,
      )
      .toArray()[0]?.object_key;
  }

  private collect(key: string, bytes: number) {
    const result = new Uint8Array(bytes);
    let offset = 0;
    for (const { data } of this.sql.exec<{ data: ArrayBuffer }>(
      "SELECT data FROM dsh_chunks WHERE key=? ORDER BY seq",
      key,
    )) {
      result.set(new Uint8Array(data), offset);
      offset += data.byteLength;
    }
    if (offset !== bytes)
      throw new AttachmentError("附件内容不完整", "ATTACHMENT_CORRUPT");
    return result;
  }

  async putStream(
    ...[data, signal, hash, name]: Parameters<StorageIO["putStream"]>
  ) {
    const temp = "pending:" + crypto.randomUUID();
    let bytes = 0,
      seq = 0;
    try {
      signal?.throwIfAborted();
      for await (const chunk of data) {
        signal?.throwIfAborted();
        hash.update(chunk);
        bytes += chunk.length;
        for (let i = 0; i < chunk.length; i += chunkSize)
          this.insert(temp, seq++, chunk.subarray(i, i + chunkSize));
      }
      signal?.throwIfAborted();
      const sha256 = hash.digest("hex");
      await this.put(sha256, this.collect(temp, bytes), undefined, name);
      return { sha256, bytes };
    } finally {
      this.sql.exec("DELETE FROM dsh_chunks WHERE key=?", temp);
    }
  }

  private size(key: string) {
    const row = this.sql
      .exec<{ bytes: number }>("SELECT bytes FROM dsh_objects WHERE key=?", key)
      .toArray()[0];
    if (!row) throw Object.assign(new Error("附件不存在"), { code: "ENOENT" });
    return row.bytes;
  }

  async *chunks(key: string, name?: string) {
    if (
      name !== undefined &&
      !this.sql
        .exec("SELECT 1 FROM dsh_file_names WHERE key=? AND name=?", key, name)
        .toArray().length
    )
      throw Object.assign(new Error("附件名不存在"), { code: "ENOENT" });
    const bytes = this.size(key);
    const object = this.objectKey(key);
    if (!object) {
      yield this.collect(key, bytes);
      return;
    }
    const file = await this.bucket.get(object);
    if (!file)
      throw new AttachmentError("附件内容不存在", "ATTACHMENT_CORRUPT");
    let read = 0;
    for await (const chunk of file.body) {
      read += chunk.length;
      yield chunk;
    }
    if (read !== bytes)
      throw new AttachmentError("附件内容不完整", "ATTACHMENT_CORRUPT");
  }

  async read(key: string) {
    const result = new Uint8Array(this.size(key));
    let offset = 0;
    for await (const chunk of this.chunks(key)) {
      result.set(chunk, offset);
      offset += chunk.length;
    }
    return result;
  }

  removeQueue(session: string, item?: string) {
    const prefix = "queued:" + session + ":";
    if (item)
      return this.storage.transactionSync(() => this.remove(prefix + item));
    const queued = this.sql
      .exec<{ session: string }>(
        "SELECT DISTINCT session FROM dsh_attachment_refs WHERE session GLOB ?",
        prefix + "*",
      )
      .toArray();
    for (const row of queued) this.remove(row.session);
  }

  remove(id: string) {
    const refs = this.sql
      .exec<{ owner: string }>(
        "SELECT owner FROM dsh_attachment_refs WHERE session=?",
        id,
      )
      .toArray();
    this.sql.exec("DELETE FROM dsh_attachment_refs WHERE session=?", id);
    for (const { owner } of refs) {
      if (
        this.sql
          .exec(
            "SELECT 1 FROM dsh_attachment_refs WHERE owner=? LIMIT 1",
            owner,
          )
          .toArray().length
      )
        continue;
      this.sql.exec(
        "DELETE FROM dsh_chunks WHERE key IN (SELECT key FROM dsh_objects WHERE owner=?)",
        owner,
      );
      this.sql.exec("DELETE FROM dsh_file_names WHERE key=?", owner.slice(7));
      this.sql.exec("DELETE FROM dsh_objects WHERE owner=?", owner);
    }
  }
}

// Include inherited user events on forks, in the log append transaction.
export function linkAttachments(
  sql: SqlStorage,
  id: string,
  event: SessionEvent,
) {
  if (event.type === "agent/inbox/spliced") {
    for (const message of event.data.inserted)
      if ("queuedFor" in message && message.queuedFor === id) {
        link(sql, "queued:" + id + ":" + message.id, message);
        // The durable queue now owns the upload. A paused or multi-turn
        // agent can outlive the prompt and its subsequent deletion.
        sql.exec(
          "DELETE FROM dsh_attachment_refs WHERE session=?",
          "pending:" + message.id,
        );
      }
  }
  if (event.type === "user/message") {
    link(sql, id, event.data);
    if ("queuedFor" in event.data)
      sql.exec(
        "DELETE FROM dsh_attachment_refs WHERE session=?",
        "queued:" + id + ":" + event.data.id,
      );
  }
}

function link(sql: SqlStorage, id: string, message: UserMessage) {
  for (const block of message.content)
    if (block.type === "image" || block.type === "file")
      sql.exec(
        "INSERT OR IGNORE INTO dsh_attachment_refs VALUES(?,?)",
        id,
        block.attachment.attachmentId,
      );
}
