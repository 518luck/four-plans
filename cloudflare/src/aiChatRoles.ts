import {
  AI_CHAT_ROLE_LIMITS,
  type AiChatRole,
  type AiChatSpace,
  type MascotChatSettings,
} from "../../shared/contracts";
import type { AgentExtension } from "./agent/extensions";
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

export async function resolveChatRole(
  db: DB,
  settings: MascotChatSettings,
  space: AiChatSpace,
  selected: string | null,
  saved?: string,
) {
  if (selected !== null)
    return {
      role: await requireAiChatRole(db, selected),
      useGeneralRole: false,
    };
  if (space === "mascot") return resolveMascotRole(db, settings);
  return {
    role: await loadAiChatRole(db, saved ?? settings.persona),
    useGeneralRole: false,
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

const quitTopic =
  /戒烟|烟瘾|抽烟|吸烟|香烟|复吸|\b(?:smok(?:e|es|ing)|cigarettes?|nicotine)\b/i;
const sentences = new Intl.Segmenter("zh", { granularity: "sentence" });

export function roleExtension(
  role: AiChatRole,
  useGeneralRole: boolean,
  prompt: string,
): AgentExtension {
  const extension: AgentExtension = {};
  if (role.enabled) {
    const details = role.description
      ? `说明：${role.description}\n${role.instructions}`
      : role.instructions;
    extension.system =
      role.id === "quit_coach"
        ? [
            "遇到天气、日常问候等请求，直接按通用助手回应。只有用户主动聊到吸烟、戒烟，或要求回顾相关记录时，才启用下面的角色指令。",
            `戒烟相关话题的角色是「${role.name}」。\n${details}`,
          ].join("\n")
        : `当前角色是${role.name}。\n${details}`;
  }

  // A previous assistant's smoking advice is not evidence that the user smokes.
  if (useGeneralRole && !quitTopic.test(prompt)) {
    extension.transformHistory = (history) => {
      if (
        history.some(
          (message) =>
            message.role === "user" && quitTopic.test(message.content),
        )
      )
        return history;
      return history.flatMap((message) => {
        if (message.role !== "assistant" || !quitTopic.test(message.content))
          return [message];
        const relevant = Array.from(
          sentences.segment(message.content),
          ({ segment }) => segment,
        )
          .filter((sentence) => !quitTopic.test(sentence))
          .join("")
          .trim();
        return relevant ? [{ ...message, content: relevant }] : [];
      });
    };
  }
  return extension;
}
