import type { ChatRun, ChatProgress } from "../../../shared/chatRuns";
import { chatSummaries, findChatReply, findSession } from "../aiChat";

// A conversation has one cursor. Successful turns already have their durable
// request ID in D1. Keep bodies here only while they have no committed reply.
type Cursor = Omit<ChatRun, "session"> & { failed: string[] };
type Draft = Omit<ChatProgress, "session" | "unread"> & { sessionId: string };
const cursorKey = (session: string) => "chat:last:" + session;
const draftKey = (id: string) => "chat:draft:" + id;

export class Receipts {
  private kv: SyncKvStorage;

  constructor(
    private storage: DurableObjectStorage,
    private db: D1Database,
  ) {
    this.kv = storage.kv;
    this.importPrevious();
  }

  latest(session: string) {
    return this.kv.get<Cursor>(cursorKey(session));
  }

  private draft(id: string) {
    return this.kv.get<Draft>(draftKey(id));
  }

  // On an existing deployment copy only the last receipt and unsaved turns.
  // Leave the old data untouched. New objects never create a runs table.
  private importPrevious() {
    if (
      this.kv.get("chat:imported") ||
      !this.storage.sql
        .exec("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='runs'")
        .toArray().length
    )
      return;
    this.storage.transactionSync(() => {
      const rows = this.storage.sql.exec<{
        id: string;
        session: string;
        state: ChatRun["state"];
        startedAt: number;
        unread: number;
        partial: string;
      }>(
        `SELECT id,session,state,json_extract(info,'$.startedAt') AS startedAt,unread,partial
         FROM runs WHERE state <> 'complete' OR rowid IN
          (SELECT MAX(rowid) FROM runs GROUP BY session) ORDER BY rowid`,
      );
      for (const {
        id,
        session,
        state,
        startedAt,
        unread,
        partial,
      } of rows.toArray()) {
        this.write(
          session,
          { id, state, startedAt, unread: !!unread },
          JSON.parse(partial),
        );
      }
      this.kv.put("chat:imported", true);
    });
  }

  private write(
    session: string,
    info: Omit<ChatRun, "session">,
    partial: object,
  ) {
    const last = this.latest(session);
    const { id, startedAt, state, unread } = info;
    if (state === "complete") this.kv.delete(draftKey(id));
    else
      this.kv.put(draftKey(id), {
        ...partial,
        id,
        startedAt,
        state,
        sessionId: session,
      });
    if (last?.id === id && last.state === state) return;
    const failed = last?.failed ?? [];
    if (state === "failed" || state === "interrupted") failed.push(id);
    this.kv.put(cursorKey(session), { id, startedAt, state, unread, failed });
  }

  save(info: ChatRun, partial: object) {
    this.storage.transactionSync(() =>
      this.write(
        info.session.id,
        { ...info, unread: info.state !== "running" },
        partial,
      ),
    );
  }

  // DSH repairs an interrupted event log. Only D1 can confirm whether the
  // business transaction had already committed when the object was evicted.
  restore(ctx: DurableObjectState) {
    const pending = this.cursors().filter(
      ([, last]) => last.state === "running",
    );
    if (!pending.length) return;
    ctx.blockConcurrencyWhile(async () => {
      for (const [session, last] of pending) {
        const committed = await findChatReply(this.db, last.id);
        const draft = this.draft(last.id);
        this.storage.transactionSync(() =>
          this.write(
            session,
            {
              ...last,
              state:
                committed?.sessionId === session ? "complete" : "interrupted",
              unread: true,
            },
            { ...draft, error: "后台任务中断，生成未完成" },
          ),
        );
      }
    });
  }

  private cursors(): [string, Cursor][] {
    const prefix = cursorKey("");
    return Array.from(this.kv.list<Cursor>({ prefix }), ([key, value]) => [
      key.slice(prefix.length),
      value,
    ]);
  }

  async finished(session: string, id: string) {
    const last = this.latest(session);
    if (last?.id === id) return last.state !== "running";
    const draft = this.draft(id);
    if (draft) return draft.sessionId === session && draft.state !== "running";
    return (await findChatReply(this.db, id))?.sessionId === session;
  }

  async accepted(id: string) {
    return !!this.draft(id) || !!(await findChatReply(this.db, id));
  }

  private progress(
    draft: Draft,
    session: ChatRun["session"],
    unread = false,
  ): ChatProgress {
    const { sessionId, ...details } = draft;
    if (details.state !== "running") {
      details.toolCalls?.forEach((call) => {
        if (call.state === "running") call.state = "interrupted";
      });
      details.thinking?.forEach((thought) => delete thought.active);
    }
    return { ...details, session, unread };
  }

  async read(id: string) {
    const draft = this.draft(id);
    const source = draft ?? (await findChatReply(this.db, id));
    if (!source) return;
    const session = await findSession(this.db, source.sessionId);
    if (session?.space !== "chat") return;
    const last = this.latest(session.id);
    const unread = last?.id === id && last.unread;
    if (draft) return this.progress(draft, session, unread);
    return {
      id,
      session,
      startedAt: last?.id === id ? last.startedAt : source.startedAt,
      state: "complete" as const,
      unread,
    };
  }

  async history(sessionId: string) {
    const session = await findSession(this.db, sessionId);
    const last = this.latest(sessionId);
    if (!last || !session) return null;
    const { failed, ...info } = last;
    const draft = this.draft(last.id);
    const latest = draft
      ? this.progress(draft, session, last.unread)
      : { ...info, session };
    const prior = failed
      .filter((id) => id !== last.id)
      .map((id) => this.progress(this.draft(id)!, session));
    return { ...latest, prior };
  }

  async list(excluded: string[]) {
    const items = this.cursors().filter(
      ([id, last]) =>
        (last.state === "running" || last.unread) && !excluded.includes(id),
    );
    const sessions = await chatSummaries(
      this.db,
      items.map(([id]) => id),
    );
    return items
      .flatMap(([id, { failed, ...info }]) => {
        const session = sessions.get(id);
        return session ? [{ ...info, session }] : [];
      })
      .sort((a, b) => b.startedAt - a.startedAt);
  }

  seen(session: string, id: string) {
    const last = this.latest(session);
    if (last?.id === id && last.unread)
      this.kv.put(cursorKey(session), { ...last, unread: false });
  }

  remove(session: string) {
    const last = this.latest(session);
    if (!last) return;
    this.storage.transactionSync(() => {
      for (const id of last.failed) this.kv.delete(draftKey(id));
      this.kv.delete(draftKey(last.id));
      this.kv.delete(cursorKey(session));
      // An explicit conversation deletion includes its pre-upgrade snapshots.
      if (this.kv.get("chat:imported"))
        this.storage.sql.exec("DELETE FROM runs WHERE session=?", session);
    });
  }
}
