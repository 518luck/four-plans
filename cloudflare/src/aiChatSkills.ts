import type { AgentTool } from "@earendil-works/pi-agent-core";
import { isMap, parseDocument, stringify } from "yaml";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  type AiChatSkillMetadata,
  type AiChatSkillSummary,
} from "../../shared/contracts";
import { messageTokens } from "./agent/context";
import { bad, boolean, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare">;
type SkillRow = AiChatSkillMetadata & { enabled: number };

function skillSummary(row: SkillRow): AiChatSkillSummary {
  return { ...row, enabled: Boolean(row.enabled) };
}

function splitSkillMarkdown(markdown: string) {
  const start = /^\uFEFF?---[ \t]*\r?\n/.exec(markdown);
  if (!start) return bad("SKILL.md 须以 YAML 元数据区开头（---）");
  const content = markdown.slice(start[0].length);
  const end = /^---[ \t]*(?:\r?\n|$)/m.exec(content);
  if (!end) return bad("SKILL.md 的 YAML 元数据区缺少结束标记（---）");
  return {
    yaml: content.slice(0, end.index),
    instructions: content.slice(end.index + end[0].length),
  };
}

export async function listAiChatSkills(db: DB) {
  const { results } = await db
    .prepare(
      "SELECT name, description, enabled FROM ai_chat_skills WHERE user_id = 1 ORDER BY name",
    )
    .all<SkillRow>();
  return results.map(skillSummary);
}

export async function setAiChatSkillEnabled(
  db: DB,
  body: Record<string, unknown>,
) {
  const row = await db
    .prepare(
      `UPDATE ai_chat_skills SET enabled = ? WHERE user_id = 1 AND name = ?
       RETURNING name, description, enabled`,
    )
    .bind(Number(boolean(body.enabled)), text(body.name))
    .first<SkillRow>();
  if (!row) throw new HttpError(404, "找不到这项技能", "not_found");
  return skillSummary(row);
}

export function createAiChatSkill(db: DB, body: Record<string, unknown>) {
  const metadata = stringify({
    name: text(body.name).trim().normalize("NFKC"),
    description: text(body.description).trim(),
  });
  const markdown = `---\n${metadata}---\n${text(body.instructions)}`;
  return saveSkillMarkdown(db, markdown, false);
}

export function importAiChatSkill(db: DB, value: unknown) {
  return saveSkillMarkdown(db, text(value), true);
}

export function parseSkillMarkdown(markdown: string): AiChatSkillMetadata {
  if (
    new TextEncoder().encode(markdown).byteLength > AI_CHAT_SKILL_FILE_MAX_BYTES
  )
    throw new HttpError(413, "SKILL.md 超过 64 KB");

  const { yaml, instructions } = splitSkillMarkdown(markdown);
  const document = parseDocument(yaml, { prettyErrors: false });
  if (document.errors.length || !isMap(document.contents))
    return bad("SKILL.md 的 YAML 元数据格式不正确");

  const rawName = document.get("name");
  const name =
    typeof rawName === "string" ? rawName.trim().normalize("NFKC") : "";
  if (
    [...name].length > 64 ||
    name !== name.toLowerCase() ||
    !/^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(name)
  )
    return bad("name 须为 1–64 个字符，使用小写字母、数字或单个连字符");

  const rawDescription = document.get("description");
  const description =
    typeof rawDescription === "string" ? rawDescription.trim() : "";
  if (!description || [...description].length > 1024)
    return bad("description 须为 1–1024 个字符，请填写技能用途和适用场景");
  if (!instructions.trim()) return bad("请在 YAML 元数据区之后填写技能指令");

  return { name, description };
}

async function saveSkillMarkdown(db: DB, markdown: string, replace: boolean) {
  const { name, description } = parseSkillMarkdown(markdown);
  const skill = await db
    .prepare(
      `INSERT INTO ai_chat_skills (name, description, markdown) VALUES (?, ?, ?)
       ON CONFLICT(user_id, name) DO UPDATE SET description = excluded.description,
       markdown = excluded.markdown WHERE ? RETURNING name, description, enabled`,
    )
    .bind(name, description, markdown, Number(replace))
    .first<SkillRow>();
  if (!skill)
    throw new HttpError(409, "同名技能已存在，请换一个名称", "skill_exists");
  return skillSummary(skill);
}

export async function prepareChatSkills(db: DB, inputBudget: number) {
  const guide =
    "以下是可用的 Agent Skills。根据名称和描述判断是否适用于当前请求。适用时，先调用 load_skill 读取对应的完整指令，再按指令处理当前任务。";
  const catalog: AiChatSkillMetadata[] = [];
  let remaining = Math.floor(inputBudget / 4) - messageTokens(guide);
  const { results } = await db
    .prepare(
      "SELECT name, description FROM ai_chat_skills WHERE user_id = 1 AND enabled = 1 ORDER BY name",
    )
    .all<AiChatSkillMetadata>();
  for (const skill of results) {
    const size = messageTokens(JSON.stringify(skill));
    if (size > remaining) continue;
    catalog.push(skill);
    remaining -= size;
  }
  if (!catalog.length) return { tools: [] };

  const available = new Set(catalog.map(({ name }) => name));
  const tool: AgentTool = {
    name: "load_skill",
    label: "读取技能",
    description: "读取系统提示词技能目录中指定技能的完整 Markdown 指令。",
    parameters: {
      type: "object",
      properties: { name: { type: "string", description: "目录中的技能名称" } },
      required: ["name"],
      additionalProperties: false,
    },
    execute: async (_id, args) => {
      const { name } = (args ?? {}) as { name?: unknown };
      if (typeof name !== "string" || !available.has(name))
        throw new Error("请使用技能目录中的名称");
      const markdown = await db
        .prepare(
          "SELECT markdown FROM ai_chat_skills WHERE user_id = 1 AND name = ? AND enabled = 1",
        )
        .bind(name)
        .first<string>("markdown");
      if (!markdown) throw new Error("这项技能已不可用");
      const { instructions } = splitSkillMarkdown(markdown);
      if (messageTokens(instructions) > Math.floor(inputBudget / 2))
        throw new Error(
          "技能正文超过当前模型的读取预算，请使用更大上下文的模型",
        );
      return {
        content: [{ type: "text", text: instructions }],
        details: undefined,
      };
    },
  };
  return { tools: [tool], toolPrompt: `${guide}\n${JSON.stringify(catalog)}` };
}
