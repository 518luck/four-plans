import type { AiChatMessage, MascotConversation } from "../../shared/contracts";
import { hash } from "./auth";
import { addDays, beijingDate } from "./domain";

type DB = Pick<D1Database, "prepare">;

export async function mascotSessionId(date: string) {
  return (await hash(`mascot-conversation:1:${date}`)).slice(0, 24);
}

export async function loadMascotConversation(
  db: DB,
  now: Date,
): Promise<MascotConversation> {
  const date = beijingDate(now);
  return { date, messages: await dayMessages(db, date) };
}

export async function dayMessages(
  db: DB,
  date: string,
  excludeSession = "",
  limit = -1,
) {
  const start = new Date(`${date}T00:00:00+08:00`).toISOString();
  const end = new Date(`${addDays(date, 1)}T00:00:00+08:00`).toISOString();
  const { results } = await db
    .prepare(
      `SELECT message.id, message.role, message.content, message.model,
              message.created_at AS createdAt
       FROM ai_chat_sessions AS session
       JOIN ai_chat_messages AS message ON session.id = message.session_id
       WHERE session.user_id = 1 AND session.space = 'mascot' AND session.id <> ?
         AND message.created_at >= ? AND message.created_at < ?
       ORDER BY message.created_at DESC, message.rowid DESC LIMIT ?`,
    )
    .bind(excludeSession, start, end, limit)
    .all<AiChatMessage>();
  return results.reverse();
}
