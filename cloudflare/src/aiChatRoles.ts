import {
  AI_CHAT_ROLE_LIMITS,
  type AiChatRole,
  type MascotChatSettings,
} from "../../shared/contracts";
import { randomToken } from "./auth";
import { bad, boolean, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
type RoleRow = Omit<AiChatRole, "enabled"> & { enabled: number };
const columns = "id, name, instructions, description, enabled";
const roleFilter = "id = ? AND user_id = 1";

function chatRole(row: RoleRow): AiChatRole {
  return { ...row, enabled: Boolean(row.enabled) };
}

export async function listAiChatRoles(db: DB) {
  const { results } = await db
    .prepare(
      `SELECT ${columns} FROM ai_chat_roles WHERE user_id = 1
       ORDER BY substr(id, 1, 7) = 'custom_', rowid`,
    )
    .all<RoleRow>();
  return { roles: results.map(chatRole) };
}

export async function setAiChatRoleEnabled(
  db: DB,
  id: string,
  enabled: unknown,
) {
  const row = await db
    .prepare(
      `UPDATE ai_chat_roles SET enabled = ? WHERE ${roleFilter} RETURNING ${columns}`,
    )
    .bind(Number(boolean(enabled)), id)
    .first<RoleRow>();
  if (!row) throw new HttpError(404, "找不到这个角色", "not_found");
  return chatRole(row);
}

export async function loadAiChatRole(db: DB, id: string) {
  const role = await db
    .prepare(`SELECT ${columns} FROM ai_chat_roles WHERE ${roleFilter}`)
    .bind(id)
    .first<RoleRow>();
  return role ? chatRole(role) : bad("请选择有效的助手角色");
}

export async function requireAiChatRole(db: DB, id: string) {
  const role = await loadAiChatRole(db, id);
  if (!role.enabled) return bad("该角色已停用，请先在「更多」中启用");
  return role;
}

export async function resolveMascotRole(
  db: DB,
  settings: Pick<MascotChatSettings, "persona" | "mascotPersona">,
) {
  const role = await loadAiChatRole(
    db,
    settings.mascotPersona ?? settings.persona,
  );
  const useGeneralRole =
    role.enabled &&
    !settings.mascotPersona &&
    role.id === "quit_coach" &&
    !(await db
      .prepare("SELECT 1 FROM quit_profiles WHERE user_id = 1")
      .first());
  return {
    role: useGeneralRole ? await loadAiChatRole(db, "general") : role,
    useGeneralRole,
  };
}

export async function saveAiChatRole(
  db: DB,
  body: Record<string, unknown>,
  id?: string,
) {
  const name = text(body.name).trim();
  const instructions = text(body.instructions).trim();
  const description =
    body.description === undefined ? null : text(body.description).trim();
  if (!name || name.length > AI_CHAT_ROLE_LIMITS.name || /[\r\n]/.test(name))
    return bad(`名称需为 1–${AI_CHAT_ROLE_LIMITS.name} 字，不可换行`);
  if (!instructions || instructions.length > AI_CHAT_ROLE_LIMITS.instructions)
    return bad(`指令需为 1–${AI_CHAT_ROLE_LIMITS.instructions} 字`);
  if (
    description !== null &&
    description.length > AI_CHAT_ROLE_LIMITS.description
  )
    return bad(`说明最多 ${AI_CHAT_ROLE_LIMITS.description} 字`);
  const role = id
    ? await db
        .prepare(
          `UPDATE ai_chat_roles SET name = ?, instructions = ?,
           description = COALESCE(?, description) WHERE ${roleFilter} RETURNING ${columns}`,
        )
        .bind(name, instructions, description, id)
        .first<RoleRow>()
    : await db
        .prepare(
          `INSERT INTO ai_chat_roles (name, instructions, description, id)
           VALUES (?, ?, ?, ?) RETURNING ${columns}`,
        )
        .bind(
          name,
          instructions,
          description ?? "",
          `custom_${randomToken(12)}`,
        )
        .first<RoleRow>();
  if (!role) throw new HttpError(404, "找不到要编辑的角色", "not_found");
  return chatRole(role);
}
