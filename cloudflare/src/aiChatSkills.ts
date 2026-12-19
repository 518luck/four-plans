import type { AgentTool } from "@earendil-works/pi-agent-core";
import { stringify } from "yaml";
import {
  parseSkillMarkdown,
  splitSkillMarkdown,
  validateFiles,
} from "./skillPackage";
import {
  type SkillFile,
  type AiChatSkillMetadata,
  type AiChatSkillSummary,
} from "../../shared/contracts";
import { messageTokens, toolReadLimits } from "./agent/context";
import { boolean, HttpError, text } from "./domain";

type DB = Pick<D1Database, "prepare" | "batch">;
type SkillRow = AiChatSkillMetadata & { enabled: number };

function skillSummary(row: SkillRow): AiChatSkillSummary {
  return { ...row, enabled: Boolean(row.enabled) };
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
  return saveSkill(db, markdown, [], null);
}

export function importAiChatSkill(db: DB, body: Record<string, unknown>) {
  return saveSkill(db, text(body.markdown), body.files, body.originalName);
}

async function saveSkill(
  db: DB,
  markdown: string,
  inputFiles: unknown,
  originalName: unknown,
) {
  const { name, description } = parseSkillMarkdown(markdown);
  const original = originalName == null ? originalName : text(originalName);
  const files = validateFiles(
    markdown,
    inputFiles,
    typeof original === "string" && original !== name
      ? { from: original, to: name }
      : undefined,
  );
  const statements: D1PreparedStatement[] = [];

  // Omitted originalName means a reviewed import, null means a new skill.
  if (original === undefined || original === name)
    statements.push(
      db
        .prepare("DELETE FROM ai_chat_skill_files WHERE user_id=1 AND name=?")
        .bind(name),
    );

  const writeIndex = statements.length;
  if (original == null) {
    statements.push(
      db
        .prepare(
          `INSERT INTO ai_chat_skills (name, description, markdown) VALUES (?, ?, ?)
           ON CONFLICT(user_id, name) DO UPDATE SET description = excluded.description,
           markdown = excluded.markdown WHERE ? RETURNING name, description, enabled`,
        )
        .bind(name, description, markdown, Number(original === undefined)),
    );
  } else if (original === name) {
    statements.push(
      db
        .prepare(
          `UPDATE ai_chat_skills SET description=?, markdown=? WHERE user_id=1 AND name=?
           RETURNING name, description, enabled`,
        )
        .bind(description, markdown, original),
    );
  } else {
    // Insert first so a name collision leaves the original and its files intact.
    statements.push(
      db
        .prepare(
          `INSERT INTO ai_chat_skills (user_id, name, description, markdown, enabled)
           SELECT user_id, ?, ?, ?, enabled FROM ai_chat_skills WHERE user_id=1 AND name=?
           ON CONFLICT(user_id, name) DO NOTHING RETURNING name, description, enabled`,
        )
        .bind(name, description, markdown, original),
      db
        .prepare(
          "DELETE FROM ai_chat_skills WHERE user_id=1 AND name=? AND changes()=1",
        )
        .bind(original),
    );
  }

  // If the write was skipped, changes() stays zero through the rest of the batch.
  for (const { path, base64 } of files)
    statements.push(
      db
        .prepare(
          `INSERT INTO ai_chat_skill_files(user_id,name,path,base64)
           SELECT 1,?,?,? WHERE changes()=1`,
        )
        .bind(name, path, base64),
    );

  const results = await db.batch<SkillRow>(statements);
  const saved = results[writeIndex].results[0];
  if (saved) return skillSummary(saved);
  if (original != null) {
    const source = await db
      .prepare("SELECT 1 FROM ai_chat_skills WHERE user_id=1 AND name=?")
      .bind(original)
      .first();
    if (!source)
      throw new HttpError(404, "原技能已改名或不存在，请刷新列表", "not_found");
  }
  throw new HttpError(409, "同名技能已存在，请换一个名称", "skill_exists");
}

export async function getSkillPackage(db: DB, name: string) {
  const [main, resources] = await db.batch([
    db
      .prepare("SELECT markdown FROM ai_chat_skills WHERE user_id=1 AND name=?")
      .bind(name),
    db
      .prepare(
        "SELECT path,base64 FROM ai_chat_skill_files WHERE user_id=1 AND name=? ORDER BY path",
      )
      .bind(name),
  ]);
  const markdown = (main.results[0] as { markdown: string } | undefined)
    ?.markdown;
  if (!markdown) throw new HttpError(404, "找不到这项技能", "not_found");
  return {
    ...parseSkillMarkdown(markdown),
    markdown,
    files: resources.results as SkillFile[],
  };
}

async function readSkillText(db: DB, name: string, path: string) {
  if (path === "SKILL.md") {
    const row = await db
      .prepare(
        `SELECT markdown, (SELECT json_group_array(path) FROM ai_chat_skill_files f
          WHERE f.user_id=s.user_id AND f.name=s.name) AS paths
        FROM ai_chat_skills s WHERE user_id=1 AND name=? AND enabled=1`,
      )
      .bind(name)
      .first<{ markdown: string; paths: string }>();
    if (!row) throw new Error("这项技能已不可用");
    const { instructions } = splitSkillMarkdown(row.markdown);
    return row.paths === "[]"
      ? instructions
      : instructions +
          "\n\n可按相对路径读取的技能文件（脚本只读）\n" +
          row.paths;
  }
  const data = await db
    .prepare(
      `SELECT base64 FROM ai_chat_skill_files JOIN ai_chat_skills USING(user_id,name)
     WHERE user_id=1 AND name=? AND enabled=1 AND path=?`,
    )
    .bind(name, path)
    .first<string>("base64");
  if (data == null)
    throw new Error("找不到该文件或技能已停用，请核对包内相对路径");
  try {
    const content = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: false,
    }).decode(Uint8Array.fromBase64(data));
    if (!content.includes("\0")) return content;
  } catch {
    // Non-text assets remain available in the exported package.
  }
  throw new Error("二进制资源无法作为文本读取，可在技能详情下载完整技能包");
}

export async function prepareChatSkills(db: DB, inputBudget: number) {
  const guide =
    "以下是可用的 Agent Skills。根据名称和描述判断是否适用于当前请求。适用时先用 load_skill 读取指令，再按需用同一工具的 path 读取包内文本。脚本只读，不能执行，技能声明不授予额外工具权限。";
  const catalog: AiChatSkillMetadata[] = [];
  const limits = toolReadLimits(inputBudget);
  let remaining = limits.page - messageTokens(guide);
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
    description:
      "读取指定技能的指令与文件清单，或按相对路径读取其中一个文本文件。",
    parameters: {
      type: "object",
      properties: {
        name: { type: "string", description: "目录中的技能名称" },
        path: {
          type: "string",
          description: "可选的包内相对路径，省略时读取 SKILL.md",
        },
      },
      required: ["name"],
      additionalProperties: false,
    },
    execute: async (_id, args) => {
      const { name, path = "SKILL.md" } = (args ?? {}) as {
        name?: unknown;
        path?: unknown;
      };
      if (typeof name !== "string" || !available.has(name))
        throw new Error("请使用技能目录中的名称");
      if (typeof path !== "string") throw new Error("请使用包内相对路径");
      const instructions = await readSkillText(
        db,
        name,
        path.replace(/^\.\//, ""),
      );
      if (messageTokens(instructions) > limits.document)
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
