import { AI_CHAT_ROLE_LIMITS, type AiChatRole } from "../../shared/contracts";
import { randomToken } from "./auth";
import { bad, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
const columns = "id, name, instructions";
const roleFilter = "id = ? AND user_id = 1";

export async function listAiChatRoles(db: DB) {
  const { results } = await db
    .prepare(
      `SELECT ${columns} FROM ai_chat_roles WHERE user_id = 1
       ORDER BY substr(id, 1, 7) = 'custom_', rowid`,
    )
    .all<AiChatRole>();
  return { roles: results };
}

export async function requireAiChatRole(db: DB, id: string) {
  const role = await db
    .prepare(`SELECT ${columns} FROM ai_chat_roles WHERE ${roleFilter}`)
    .bind(id)
    .first<AiChatRole>();
  return role ?? bad("请选择有效的助手角色");
}

export async function saveAiChatRole(
  db: DB,
  body: Record<string, unknown>,
  id?: string,
) {
  const name = text(body.name).trim();
  const instructions = text(body.instructions).trim();
  if (!name || name.length > AI_CHAT_ROLE_LIMITS.name || /[\r\n]/.test(name))
    return bad(`角色名称需为 1–${AI_CHAT_ROLE_LIMITS.name} 字，不可换行`);
  if (!instructions || instructions.length > AI_CHAT_ROLE_LIMITS.instructions)
    return bad(`角色指令需为 1–${AI_CHAT_ROLE_LIMITS.instructions} 字`);
  const role = id
    ? await db
        .prepare(
          `UPDATE ai_chat_roles SET name = ?, instructions = ? WHERE ${roleFilter} RETURNING ${columns}`,
        )
        .bind(name, instructions, id)
        .first<AiChatRole>()
    : await db
        .prepare(
          `INSERT INTO ai_chat_roles (name, instructions, id) VALUES (?, ?, ?) RETURNING ${columns}`,
        )
        .bind(name, instructions, `custom_${randomToken(12)}`)
        .first<AiChatRole>();
  if (!role) throw new HttpError(404, "角色不存在", "not_found");
  return role;
}
