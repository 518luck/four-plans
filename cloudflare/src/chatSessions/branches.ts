import type { Context } from "@deepseek-ai/cordis";
import { requestIdentity } from "../../../shared/chatRuns";
import { SessionId } from "@deepseek-ai/dsh-session";
import { globalTextModel, loadMascotSettings } from "../assistant";
import { randomToken } from "../auth";
import { HttpError, bad } from "../domain";
import { requireLlmProvider } from "../llm";
import type { createSessionHost } from "./host";
import type { Receipts } from "./receipts";

type Host = Awaited<ReturnType<typeof createSessionHost>>;
type Cut = {
  role: string;
  id: string;
  position: number;
  content: string;
  reply: string | null;
};

// Controller.fork chooses a session-UUID and retains an Agent. The application owns
// 24-hex ids and a per-turn writer. Reuse its exact observation and SessionData
// fork operation at the D1 cut, leaving the child cold until its first send.
async function forkLog(ctx: Context, parent: string, child: string, cut: Cut) {
  const sessionId = SessionId(parent);
  if (!cut.reply || !(await ctx.sessionPersistence.stat(sessionId))) return;
  using source = await ctx.sessionQuery.observeSession(sessionId);
  const events = source.events;
  const start = events.findIndex(
    (e) => e.type === "user/message" && requestIdentity(e.data) === cut.reply,
  );
  if (start < 0) return;
  const end =
    cut.role === "user"
      ? start
      : events.findIndex((e, i) => i > start && e.type === "turn/end");
  if (end < 0) return;
  const id = SessionId(child);
  const data = await source.data.fork(id, {
    at: events[end].seq,
    meta: { origin: "side", parentSession: sessionId },
  });
  try {
    await data.flush();
  } finally {
    await data.close();
  }
  for (const workspace of ctx.workspaceRegistry.list())
    if (
      ctx.workspaceRegistry.environments.mainDirectory(
        workspace.defaultEnvironmentId,
      ) === source.header.cwd
    ) {
      await workspace.attachSession(id);
      break;
    }
}

export class Branches {
  constructor(private sql: SqlStorage) {
    sql.exec(`CREATE TABLE IF NOT EXISTS chat_branches(
   id TEXT PRIMARY KEY,parent TEXT NOT NULL,cut TEXT NOT NULL,inherited INTEGER NOT NULL,created INTEGER NOT NULL);
   CREATE INDEX IF NOT EXISTS branches_parent ON chat_branches(parent);`);
  }
  ids() {
    return this.sql
      .exec<{ id: string }>("SELECT id FROM chat_branches")
      .toArray()
      .map((row) => row.id);
  }
  child(id: string) {
    return (
      this.sql.exec("SELECT 1 FROM chat_branches WHERE id=?", id).toArray()
        .length > 0
    );
  }
  async list(db: D1DatabaseSession, parent: string, receipts: Receipts) {
    const rows = this.sql
      .exec<{
        id: string;
        cut: string;
        inherited: number;
      }>(
        `SELECT b.id,b.cut,b.inherited
    FROM chat_branches b WHERE parent=? ORDER BY created DESC,rowid DESC`,
        parent,
      )
      .toArray();
    if (!rows.length) return [];
    const { results } = await db
      .prepare(
        "SELECT id,title FROM ai_chat_sessions WHERE user_id=1 AND id IN (SELECT value FROM json_each(?))",
      )
      .bind(JSON.stringify(rows.map((r) => r.id)))
      .all<{ id: string; title: string }>();
    const titles = new Map(results.map((row) => [row.id, row.title]));
    return rows
      .filter((r) => titles.has(r.id))
      .map((row) => ({
        ...row,
        title: titles.get(row.id)!,
        state: receipts.latest(row.id)?.state ?? null,
      }));
  }
  ensureRemovable(id: string) {
    if (
      this.sql
        .exec("SELECT 1 FROM chat_branches WHERE parent=? LIMIT 1", id)
        .toArray().length
    )
      throw new HttpError(409, "请先删除该会话的侧边聊天", "has_children");
  }
  remove(id: string) {
    this.sql.exec("DELETE FROM chat_branches WHERE id=?", id);
  }
  async create(
    db: D1DatabaseSession,
    host: Host,
    parent: string,
    message: unknown,
    stamp: string,
  ) {
    if (this.child(parent)) return bad("侧边聊天不能再次分支");
    if (
      message !== undefined &&
      (typeof message !== "string" ||
        !/^[a-f0-9]{24}$|^[a-f0-9]{32}$/.test(message))
    )
      return bad("消息编号无效");
    const cut = await db
      .prepare(
        `SELECT m.role,m.id,m.rowid AS position,m.content,
    CASE WHEN m.role='assistant' THEN m.id ELSE (SELECT id FROM ai_chat_messages WHERE session_id=m.session_id AND rowid>m.rowid AND role='assistant' ORDER BY rowid LIMIT 1) END AS reply
    FROM ai_chat_messages m JOIN ai_chat_sessions s ON s.id=m.session_id
    WHERE s.user_id=1 AND s.space='chat' AND s.id=?1 AND (?2 IS NULL OR m.id=?2)
    ORDER BY m.rowid DESC LIMIT 1`,
      )
      .bind(parent, message ?? null)
      .first<Cut>();
    if (!cut) throw new HttpError(404, "找不到分支起点", "not_found");
    const settings = await loadMascotSettings(db);
    const binding = settings.featureModels?.side ?? globalTextModel(settings);
    if (binding) await requireLlmProvider(db, binding);
    const id = randomToken(12);
    const title =
      Array.from(cut.content.trim().split("\n")[0]).slice(0, 30).join("") ||
      "侧边聊天";
    try {
      await forkLog(host.ctx, parent, id, cut);
      // Store the exact inherited text prefix for compaction, with fresh ids.
      // Never copy pending actions, billing data, write permissions or tool runs.
      const [, messages] = await db.batch([
        db
          .prepare(
            `INSERT INTO ai_chat_sessions(id,title,persona,provider_id,model,include_context,space,created_at,updated_at)
     SELECT ?,?,persona,COALESCE(?,provider_id),COALESCE(?,model),include_context,'chat',?,?
     FROM ai_chat_sessions WHERE id=? AND user_id=1 AND space='chat'`,
          )
          .bind(
            id,
            title,
            binding?.providerId ?? null,
            binding?.model ?? null,
            stamp,
            stamp,
            parent,
          ),
        db
          .prepare(
            `INSERT INTO ai_chat_messages (id,session_id,role,content,model,created_at)
     SELECT lower(hex(randomblob(12))),?,role,content,model,created_at FROM ai_chat_messages WHERE session_id=? AND rowid<=? ORDER BY rowid`,
          )
          .bind(id, parent, cut.position),
      ]);
      const inherited = messages.meta.changes;
      this.sql.exec(
        "INSERT INTO chat_branches VALUES(?,?,?,?,?)",
        id,
        parent,
        cut.id,
        inherited,
        Date.now(),
      );
      return { id, title, cut: cut.id, inherited, state: null };
    } catch (error) {
      await host.remove(id);
      throw error;
    }
  }
}
