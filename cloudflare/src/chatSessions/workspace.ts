import type { SessionId } from "@deepseek-ai/dsh-session";
import type { Context } from "@deepseek-ai/cordis";
import Storage, { StorageError } from "@deepseek-ai/dsh-storage";
import * as Domain from "@deepseek-ai/dsh-storage-domain";
import {
  apply as installSqlite,
  type HostedDatabase,
} from "@deepseek-ai/dsh-storage-sqlite";
import WorkspaceRegistry from "@deepseek-ai/dsh-workspace";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Only translate the official backend's table identifiers. Workspace data
// shares a Durable Object database with runs and the session event log.
function storageSql(sql: string) {
  return sql.replace(
    /\b(units|unit_globals|u_[a-z0-9_]+)\b/g,
    "dsh_storage_$1",
  );
}

class DomainDatabase implements HostedDatabase {
  constructor(private readonly storage: DurableObjectStorage) {}
  initialize(ensureTables: (db: HostedDatabase) => void, version: number) {
    this.transactionSync(() => {
      this.exec(
        "CREATE TABLE IF NOT EXISTS dsh_storage_meta(version INTEGER NOT NULL)",
      );
      const current = this.prepare("SELECT version FROM dsh_storage_meta").get()
        ?.version;
      if (current !== undefined && current !== version)
        throw new StorageError("version-mismatch", "DSH 工作区存储版本不匹配");
      ensureTables(this);
      if (current === undefined)
        this.prepare("INSERT INTO dsh_storage_meta VALUES (?)").run(version);
    });
    return this;
  }
  exec(sql: string) {
    this.storage.sql.exec(storageSql(sql));
  }
  prepare(sql: string) {
    const statement = storageSql(sql);
    const execute = (...args: SqlStorageValue[]) =>
      this.storage.sql.exec(statement, ...args);
    return {
      all: (...args: SqlStorageValue[]) => execute(...args).toArray(),
      get: (...args: SqlStorageValue[]) => execute(...args).toArray()[0],
      run: (...args: SqlStorageValue[]) => ({
        changes: execute(...args).rowsWritten,
      }),
    };
  }
  transactionSync<T>(apply: () => T) {
    return this.storage.transactionSync(apply);
  }
  close() {
    /* The Durable Object owns the connection. */
  }
}

export async function installWorkspaces(
  ctx: Context,
  storage: DurableObjectStorage,
) {
  await ctx.plugin(Storage);
  installSqlite(ctx, {
    openDatabase: (ensure, version) =>
      new DomainDatabase(storage).initialize(ensure, version),
  });
  await ctx.plugin(Domain, { backend: "sqlite" });
  // The existing chat is one account workspace. Its VFS directory is
  // only the canonical cwd checked by DSH. Session data lives in SQLite.
  const path = join(tmpdir(), "四格计划");
  await mkdir(path, { recursive: true });
  await ctx.plugin(WorkspaceRegistry, {});
  const registry = ctx.workspaceRegistry;
  await registry.initializeDefault(async () => path);
  // Existing histories can predate workspaces. Resolve the account path
  // again only on a new chat, never resurrect a deleted entry on startup.
  return {
    path,
    workspaceForNewSession: () => registry.create(path, "四格计划"),
  };
}

export async function forgetWorkspaceSession(ctx: Context, id: SessionId) {
  const registry = ctx.workspaceRegistry;
  // A Session can be pinned or archived without belonging to any workspace.
  // Detach even filtered entries, which are still stored in the durable record.
  registry.invalidateSession(id);
  await registry.unpinSession(id);
  await registry.unarchiveSession(id);
  for (const workspace of registry.list()) await workspace.detachSession(id);
}
