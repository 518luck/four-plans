import { attachmentColumns } from "./chatAttachments";
import { readChatMessage, type ChatMessageRow } from "./chatUsage";
import type { MascotConversation } from "../../shared/contracts";
import { resolveMascotRole } from "./aiChatRoles";
import { loadMascotSettings } from "./assistant";
import { hash } from "./auth";
import { beijingDate } from "../../shared/planDates.mjs";

type DB = Pick<D1Database, "prepare">;

export async function mascotSessionId(date: string) {
  return (await hash(`mascot-conversation:1:${date}`)).slice(0, 24);
}

export async function loadMascotConversation(
  db: DB,
  now: Date,
): Promise<MascotConversation> {
  const date = beijingDate(now);
  const history = db
    .prepare(
      `SELECT message.id, message.role, message.content, message.model, message.usage_json, message.proposal_json,
              message.created_at AS createdAt, ${attachmentColumns}
       FROM ai_chat_sessions AS session
       JOIN ai_chat_messages AS message ON session.id = message.session_id
       WHERE session.user_id = 1 AND session.space = 'mascot' AND session.id = ?
       ORDER BY message.created_at, message.rowid`,
    )
    .bind(await mascotSessionId(date))
    .all<ChatMessageRow>();
  const [{ results: messages }, { role }] = await Promise.all([
    history,
    loadMascotSettings(db).then((settings) => resolveMascotRole(db, settings)),
  ]);
  return { date, persona: role.id, messages: messages.map(readChatMessage) };
}
