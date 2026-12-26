import type { Context } from "@deepseek-ai/cordis";
import SqliteSessionQueryEngine, {
  SESSION_QUERY_SQLITE_SCHEMA_VERSION,
} from "@deepseek-ai/dsh-session-query-sqlite";

type Schema = (db: QueryIndex) => void;

// DSH owns the statements, FTS schema and reconciliation. Translate only
// its SQL identifiers, never bound values (including the user's query).
function indexSql(sql: string) {
  return sql
    .replace(/\bCREATE TEMP TABLE\b/g, "CREATE TABLE")
    .replace(
      /\b(?:temp\.)?(live_sessions|live_docs|persisted_sessions|persisted_docs|search_state)\b/g,
      "dsh_query_$1",
    );
}

class QueryIndex {
  constructor(private readonly storage: DurableObjectStorage) {}

  private invalidate?: () => void;

  initialize(persistent: Schema, live: Schema, invalidate: () => void) {
    this.invalidate = invalidate;
    this.transactionSync(() => {
      // PRAGMA user_version belongs to the whole database. Upgrade only
      // our derived tables, leaving application data and canonical events untouched.
      this.exec(
        "CREATE TABLE IF NOT EXISTS dsh_query_meta(version INTEGER NOT NULL)",
      );
      const version = this.prepare("SELECT version FROM dsh_query_meta").get()
        ?.version;
      if (version !== SESSION_QUERY_SQLITE_SCHEMA_VERSION) {
        this.exec("DROP TABLE IF EXISTS persisted_docs");
        this.exec("DROP TABLE IF EXISTS persisted_sessions");
        this.exec("DROP TABLE IF EXISTS search_state");
        this.exec("DELETE FROM dsh_query_meta");
        this.prepare("INSERT INTO dsh_query_meta VALUES (?)").run(
          SESSION_QUERY_SQLITE_SCHEMA_VERSION,
        );
      }
      persistent(this);
      // workerd has no TEMP schema. A fresh engine must never inherit
      // live entries from a previous isolate, including after eviction.
      this.exec("DROP TABLE IF EXISTS live_docs");
      this.exec("DROP TABLE IF EXISTS live_sessions");
      live(this);
    });
    return this;
  }

  exec(sql: string) {
    this.storage.sql.exec(indexSql(sql));
  }

  prepare(sql: string) {
    const statement = indexSql(sql);
    const execute = (...args: SqlStorageValue[]) =>
      this.storage.sql.exec(statement, ...args);
    return {
      run: execute,
      all: (...args: SqlStorageValue[]) => execute(...args).toArray(),
      get: (...args: SqlStorageValue[]) => execute(...args).toArray()[0],
    };
  }

  transactionSync(apply: () => void) {
    this.storage.transactionSync(apply);
  }

  // Deletion must also work before the first search after eviction. An
  // already-open engine would otherwise miss this change on reconciliation.
  remove(id: string) {
    if (
      !this.prepare(
        "SELECT 1 FROM sqlite_master WHERE name='dsh_query_meta'",
      ).get()
    )
      return;
    this.prepare("DELETE FROM live_docs WHERE session_id=?").run(id);
    this.prepare("DELETE FROM live_sessions WHERE id=?").run(id);
    this.prepare("DELETE FROM persisted_docs WHERE session_id=?").run(id);
    this.prepare("DELETE FROM persisted_sessions WHERE id=?").run(id);
    this.invalidate?.();
  }

  close() {
    // The Durable Object owns the connection.
    this.invalidate = undefined;
  }
}

export async function installSessionQuery(
  ctx: Context,
  storage: DurableObjectStorage,
) {
  const index = new QueryIndex(storage);
  class WorkerSessionQuery extends SqliteSessionQueryEngine {
    openIndex(persistent: Schema, live: Schema, invalidate: () => void) {
      return index.initialize(persistent, live, invalidate);
    }
  }
  await ctx.plugin(WorkerSessionQuery, {
    path: ":memory:",
    openAt: "first-search",
  });
  return index;
}
