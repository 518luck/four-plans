import { linkAttachments } from "./objects";
import type { Context } from "@deepseek-ai/cordis";
import {
  SessionId,
  SessionLogOffset,
  type SessionEvent,
  type SessionHeader,
} from "@deepseek-ai/dsh-session";
import SessionPersistence, {
  SESSION_FORK_INHERITED_COUNT_MISMATCH,
  assertContiguous,
  assertStoredId,
  assertVersion,
  checkForkSource,
  materializeCreateHeader,
  SessionAlreadyExistsError,
  SessionAlreadyOwnedError,
  SessionPersistenceNotFoundError,
  SessionPersistenceRevision,
  validateStoredEvents,
  type SessionAccess,
  type SessionDeletionReservation,
  type SessionHandleReadResult,
  type SessionPersistenceCapabilities,
  type SessionPersistenceCreateOptions,
  type SessionPersistenceOpenOptions,
  type SessionPersistenceListOptions,
  type SessionPersistenceReserveDeletionOptions,
  type SessionPersistenceStatOptions,
  type SessionPersistenceSnapshot,
} from "@deepseek-ai/dsh-session-persistence";
import { HarnessError } from "@deepseek-ai/dsh-llm";
import {
  JsonlBackendTracker,
  JsonlSessionHandle,
  type JsonlHandleStorage,
} from "@deepseek-ai/dsh-session-persistence-jsonl/src/storage.ts";
import { toHeaderLine } from "@deepseek-ai/dsh-session-persistence-jsonl/src/format.ts";

type Head = { id: string; header: string; inherited: number; next_seq: number };
function decode(row: Head) {
  const header = materializeCreateHeader(JSON.parse(row.header));
  assertStoredId(SessionId(row.id), header);
  assertVersion(header);
  toHeaderLine(header, SessionLogOffset(row.inherited));
  return header;
}

function snapshot(row: Head): SessionPersistenceSnapshot {
  return {
    header: decode(row),
    revision: SessionPersistenceRevision(String(row.next_seq)),
    eventCount: row.next_seq,
  };
}

// One coordinator per account. The Durable Object excludes other isolates;
// DSH owns handle lifetimes, writer claims, live event batching and retries.
export class SessionDatabase
  extends SessionPersistence
  implements JsonlHandleStorage
{
  private readonly tracker = new JsonlBackendTracker("chat-sqlite");
  private readonly leases = new Set<SessionId>();
  private readonly sql: SqlStorage;

  constructor(
    ctx: Context,
    private readonly storage: DurableObjectStorage,
  ) {
    super(ctx);
    this.sql = storage.sql;
    this.sql.exec(`CREATE TABLE IF NOT EXISTS dsh_sessions(
        id TEXT PRIMARY KEY, header TEXT NOT NULL, inherited INTEGER NOT NULL, next_seq INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS dsh_events(
        id TEXT NOT NULL, seq INTEGER NOT NULL, body TEXT NOT NULL, PRIMARY KEY(id,seq)
      ) WITHOUT ROWID;`);
    this.tracker.install(ctx);
  }

  private head(id: SessionId) {
    return this.sql
      .exec<Head>("SELECT * FROM dsh_sessions WHERE id=?", id)
      .toArray()[0];
  }

  async create(
    input: SessionHeader,
    options: SessionPersistenceCreateOptions = {},
  ) {
    options.signal?.throwIfAborted();
    const header = materializeCreateHeader(input);
    assertVersion(header);
    const source = options.parentSource;
    if (source !== undefined) {
      const mismatch = checkForkSource(
        header.id,
        header,
        options.inheritedEventCount,
        source,
      );
      if (mismatch !== undefined)
        throw new HarnessError(mismatch, SESSION_FORK_INHERITED_COUNT_MISMATCH);
    }
    toHeaderLine(header, options.inheritedEventCount);
    const { id } = header;
    if (this.head(id) || this.tracker.hasPending(id))
      throw new SessionAlreadyExistsError(id);
    const inheritedEventCount =
      options.inheritedEventCount ?? SessionLogOffset(0);
    this.tracker.registerCreated(header, inheritedEventCount);
    if (!source) {
      const writer = this.tracker.adopt(
        new JsonlSessionHandle(this, id, header, "write", {
          cursor: 0,
          materialized: false,
          inheritedEventCount,
        }),
      );
      return writer;
    }
    let history: SessionEvent[];
    try {
      await this.tracker.settleWriter(source.sessionId);
      const parent = this.head(source.sessionId);
      if (!parent)
        throw new SessionPersistenceNotFoundError(source.sessionId);
      const stored = this.readEvents(parent, decode(parent)).events;
      if (source.endSeq > stored.length)
        throw new HarnessError(
          `Parent Session "${source.sessionId}" is not persisted through ${source.endSeq} events`,
          "SESSION_FORK_PREFIX_NOT_PERSISTED",
        );
      history = [...stored.slice(0, source.endSeq), ...source.continuation];
    } catch (error) {
      this.tracker.releaseClaim(id);
      throw error;
    }
    const writer = this.tracker.adopt(
      new JsonlSessionHandle(this, id, header, "write", {
        cursor: 0,
        materialized: false,
        inheritedEventCount,
      }),
    );
    try {
      if (history.length) await writer.append(history, options);
      else await writer.flush(options);
      return writer;
    } catch (error) {
      try {
        await writer.close();
      } catch (closeError) {
        throw new AggregateError([error, closeError], "会话分支创建及清理失败");
      }
      throw error;
    }
  }

  async open(
    id: SessionId,
    access: SessionAccess,
    options: SessionPersistenceOpenOptions = {},
  ) {
    options.signal?.throwIfAborted();
    if (access === "read") await this.tracker.closeCompletion(id);
    options.signal?.throwIfAborted();
    const row = this.head(id);
    if (!row) {
      const pending = this.tracker.pendingOf(id);
      if (!pending) throw new SessionPersistenceNotFoundError(id);
      if (access === "write") throw new SessionAlreadyOwnedError(id);
      return this.tracker.adopt(
        new JsonlSessionHandle(this, id, pending.header, access, {
          cursor: 0,
          materialized: false,
          inheritedEventCount: pending.inheritedEventCount,
        }),
      );
    }
    const header = decode(row);
    const state = {
      cursor: row.next_seq,
      materialized: true,
      inheritedEventCount: SessionLogOffset(row.inherited),
    };
    if (access === "read")
      return this.tracker.adopt(
        new JsonlSessionHandle(this, id, header, access, state),
      );
    this.tracker.claimWrite(id);
    try {
      // Prime the upstream writer from a fully validated log before allowing
      // any append. SessionData reuses this prefix for interrupted-turn repair.
      const primed = this.readEvents(row, header);
      const lease = await this.acquireWriteLease(header);
      return this.tracker.adopt(
        new JsonlSessionHandle(
          this,
          id,
          header,
          access,
          { ...state, primed },
          lease,
        ),
      );
    } catch (error) {
      this.tracker.releaseClaim(id);
      throw error;
    }
  }

  async stat(id: SessionId, { signal }: SessionPersistenceStatOptions = {}) {
    signal?.throwIfAborted();
    const row = this.head(id);
    return row ? snapshot(row) : this.tracker.pendingOf(id);
  }

  async list({ signal }: SessionPersistenceListOptions = {}) {
    signal?.throwIfAborted();
    return [
      ...this.sql
        .exec<Head>("SELECT * FROM dsh_sessions")
        .toArray()
        .map(snapshot),
      ...Array.from(this.tracker.pendingEntries(), ([, item]) => item),
    ];
  }

  async flush() {
    await this.tracker.flushAll();
    await this.storage.sync();
  }

  capabilities(): SessionPersistenceCapabilities {
    return { delete: true };
  }

  async reserveDeletion(
    id: SessionId,
    options: SessionPersistenceReserveDeletionOptions = {},
  ): Promise<SessionDeletionReservation> {
    options.signal?.throwIfAborted();
    this.tracker.claimWrite(id);
    let state: "held" | "released" | "deleted" = "held";
    const reservation: SessionDeletionReservation = {
      delete: async () => {
        if (state !== "held")
          throw new Error(
            `session "${id}": the deletion reservation is already ${state}`,
          );
        const stored = !!this.head(id);
        if (stored) this.remove(id);
        this.tracker.releaseClaim(id);
        this.tracker.dropDeletion(id);
        this.notifyFlushed(id);
        state = "deleted";
      },
      release: async () => {
        if (state !== "held") return;
        this.tracker.releaseClaim(id);
        this.tracker.dropDeletion(id);
        state = "released";
      },
      [Symbol.asyncDispose]: async () => {
        await reservation.release();
      },
    };
    this.tracker.adoptDeletion(reservation, id);
    return reservation;
  }

  async acquireWriteLease({ id }: SessionHeader) {
    if (this.leases.has(id)) throw new SessionAlreadyOwnedError(id);
    this.leases.add(id);
    return {
      release: async () => {
        this.leases.delete(id);
      },
    };
  }

  async persistBatch(
    header: SessionHeader,
    events: readonly SessionEvent[],
    materialized: boolean,
    inherited: SessionLogOffset,
  ) {
    const { id } = header;
    // JsonlSessionHandle has detached both explicit appends and live events.
    const batch = validateStoredEvents(header, [...events]);
    this.storage.transactionSync(() => {
      if (!materialized)
        this.sql.exec(
          "INSERT INTO dsh_sessions(id,header,inherited,next_seq) VALUES(?,?,?,0)",
          id,
          JSON.stringify(header),
          inherited,
        );
      const row = this.head(id);
      if (!row) throw new SessionPersistenceNotFoundError(id);
      assertContiguous(id, batch, row.next_seq);
      for (const event of batch) {
        linkAttachments(this.sql, id, event);
        this.sql.exec(
          "INSERT INTO dsh_events(id,seq,body) VALUES(?,?,?)",
          id,
          event.seq,
          JSON.stringify(event),
        );
      }
      this.sql.exec(
        "UPDATE dsh_sessions SET next_seq=? WHERE id=?",
        row.next_seq + batch.length,
        id,
      );
    });
    this.tracker.materialized(id);
  }

  persistHeader(header: SessionHeader, inherited: SessionLogOffset) {
    return this.persistBatch(header, [], false, inherited);
  }

  async resolveCurrentLog(id: SessionId, signal?: AbortSignal) {
    signal?.throwIfAborted();
    return this.head(id) ? id : undefined;
  }

  async readStoredLog(
    _path: string,
    id: SessionId,
    signal?: AbortSignal,
  ): Promise<SessionHandleReadResult> {
    signal?.throwIfAborted();
    const row = this.head(id);
    if (!row) throw new SessionPersistenceNotFoundError(id);
    return this.readEvents(row, decode(row));
  }

  private readEvents(
    row: Head,
    header: SessionHeader,
  ): SessionHandleReadResult {
    const { id } = header;
    const events: SessionEvent[] = [];
    for (const item of this.sql.exec<{ body: string }>(
      "SELECT body FROM dsh_events WHERE id=? ORDER BY seq",
      id,
    )) {
      events.push(JSON.parse(item.body));
    }
    if (events.length !== row.next_seq) throw new Error("会话事件数量不一致");
    assertContiguous(id, events, 0);
    return {
      eventState: "shared-frozen",
      events: validateStoredEvents(header, events),
    };
  }

  async truncateTornTail(): Promise<never> {
    // SQLite rolls back the entire batch. No file offsets are ever issued.
    throw new Error("SQLite 会话不支持按字节截断");
  }

  hasPendingSession(id: SessionId) {
    return this.tracker.hasPending(id);
  }

  releaseHandle(handle: JsonlSessionHandle, materialized: boolean) {
    this.tracker.release(handle, materialized);
  }

  // The host removes canonical and derived rows in a single transaction.
  remove(id: SessionId) {
    if (this.tracker.hasPending(id) || this.leases.has(id))
      throw new SessionAlreadyOwnedError(id);
    this.sql.exec("DELETE FROM dsh_events WHERE id=?", id);
    this.sql.exec("DELETE FROM dsh_sessions WHERE id=?", id);
  }
}
