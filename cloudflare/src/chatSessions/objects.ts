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
  constructor(private readonly storage: DurableObjectStorage) {
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS dsh_objects(
      key TEXT PRIMARY KEY, owner TEXT NOT NULL, bytes INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS dsh_object_owner ON dsh_objects(owner);
    CREATE TABLE IF NOT EXISTS dsh_chunks(
      key TEXT NOT NULL, seq INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY(key,seq)
    ) WITHOUT ROWID;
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
    this.storage.transactionSync(() => {
      if (name !== undefined) this.alias(key, name);
      if (key.startsWith("sha256:")) {
        // Request variants are replaceable caches, unlike immutable originals.
        this.sql.exec("DELETE FROM dsh_chunks WHERE key=?", key);
        this.sql.exec("DELETE FROM dsh_objects WHERE key=?", key);
      } else if (this.exists(key, data.length)) return;
      this.sql.exec(
        "INSERT INTO dsh_objects VALUES(?,?,?)",
        key,
        owner,
        data.length,
      );
      for (let i = 0; i < data.length; i += chunkSize)
        this.insert(key, i / chunkSize, data.subarray(i, i + chunkSize));
    });
    await this.storage.sync();
  }

  private exists(key: string, bytes: number) {
    const row = this.sql
      .exec("SELECT bytes FROM dsh_objects WHERE key=?", key)
      .toArray()[0];
    if (row && row.bytes !== bytes)
      throw new AttachmentError("附件长度不一致", "ATTACHMENT_CORRUPT");
    if (row) {
      const digest = createHash("sha256");
      for (const part of this.chunks(key)) digest.update(part);
      if (digest.digest("hex") !== key)
        throw new AttachmentError("已有附件摘要不一致", "ATTACHMENT_CORRUPT");
    }
    return !!row;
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
      this.storage.transactionSync(() => {
        this.alias(sha256, name);
        if (this.exists(sha256, bytes)) return;
        this.sql.exec(
          "INSERT INTO dsh_objects VALUES(?,?,?)",
          sha256,
          "sha256:" + sha256,
          bytes,
        );
        this.sql.exec("UPDATE dsh_chunks SET key=? WHERE key=?", sha256, temp);
      });
      await this.storage.sync();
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

  *chunks(key: string, name?: string) {
    if (
      name !== undefined &&
      !this.sql
        .exec("SELECT 1 FROM dsh_file_names WHERE key=? AND name=?", key, name)
        .toArray().length
    )
      throw Object.assign(new Error("附件名不存在"), { code: "ENOENT" });
    const bytes = this.size(key);
    let read = 0;
    for (const { data } of this.sql.exec<{ data: ArrayBuffer }>(
      "SELECT data FROM dsh_chunks WHERE key=? ORDER BY seq",
      key,
    )) {
      read += data.byteLength;
      yield new Uint8Array(data);
    }
    if (read !== bytes)
      throw new AttachmentError("附件内容不完整", "ATTACHMENT_CORRUPT");
  }

  read(key: string) {
    const result = new Uint8Array(this.size(key));
    let offset = 0;
    for (const chunk of this.chunks(key)) {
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
