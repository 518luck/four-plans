import type { AgentTool } from "@earendil-works/pi-agent-core";
import {
  isModelInvocable,
  loadSkillCatalog,
  manifest,
  parseSkill,
  type SkillManifestResource,
} from "agents/skills";
import { runSkillTool, type SkillExecution } from "./skillSandbox";
import { stringify } from "yaml";
import { parseSkillMarkdown, validateFiles } from "./skillPackage";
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

async function readPackage(db: DB, name: string, enabledOnly: boolean) {
  const [main, resources] = await db.batch([
    db
      .prepare(
        "SELECT markdown FROM ai_chat_skills WHERE user_id=1 AND name=? AND (?=0 OR enabled=1)",
      )
      .bind(name, Number(enabledOnly)),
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
    markdown,
    files: resources.results as SkillFile[],
  };
}

export async function getSkillPackage(db: DB, name: string) {
  const pack = await readPackage(db, name, false);
  return { ...parseSkillMarkdown(pack.markdown), ...pack };
}

function resource({ path, base64 }: SkillFile): SkillManifestResource {
  try {
    const content = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: false,
    }).decode(Uint8Array.fromBase64(base64));
    if (!content.includes("\0")) return { path, content, encoding: "text" };
  } catch {
    /* Binary resources stay encoded until a visual model or the sandbox needs them. */
  }
  return { path, content: base64, encoding: "base64" };
}

async function activate(db: DB, name: string) {
  const pack = await readPackage(db, name, true);
  const parsed = parseSkill(pack.markdown);
  if (!parsed.ok) throw parsed.error;
  if (!isModelInvocable(parsed.value)) throw Error("该技能禁止模型自主调用");
  const { description, body, metadata, compatibility, license, allowedTools } =
    parsed.value;
  const source = manifest({
    id: "d1",
    skills: [
      {
        name,
        description,
        body,
        metadata,
        compatibility,
        license,
        allowedTools: allowedTools.join(" "),
        resources: pack.files.map(resource),
      },
    ],
  });
  const catalog = await loadSkillCatalog([source]);
  const activation = catalog.activate(name);
  if (!activation.ok) throw activation.error;
  return {
    pack,
    catalog,
    instructions: pack.files.length ? activation.value : parsed.value.body,
  };
}

export async function prepareChatSkills(
  db: DB,
  inputBudget: number,
  imageInput: boolean,
  execution?: SkillExecution,
) {
  const guide =
    "以下是可用的 Agent Skills。根据名称和描述判断是否适用。先用 load_skill 读取指令，再按需用 path 读取包内资源。技能声明不授予额外工具权限。" +
    (execution
      ? "执行能力以本轮工具为准，技能内的环境说明可能已过时。如有 run_skill，用户要求交付文件时用它实际生成。没有匹配的技能也可直接调用，省略 name。只报告成功交付的文件，系统自动附加下载链接。"
      : "脚本只读，不能执行。");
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

  const available = new Set(catalog.map(({ name }) => name));
  const active = new Map<string, Awaited<ReturnType<typeof activate>>>();
  const tool: AgentTool = {
    name: "load_skill",
    label: "读取技能",
    description:
      "读取指定技能的指令与文件清单，或按相对路径读取其中一个文本文件或图片。",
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
      const loaded = active.get(name) ?? (await activate(db, name));
      if (active.has(name)) await requireEnabled(db, name);
      let instructions = loaded.instructions;
      if (path !== "SKILL.md") {
        const read = await loaded.catalog.readResource({
          name,
          path: path.replace(/^\.\//, ""),
        });
        if (!read.ok) throw Error("找不到该文件，请核对包内相对路径");
        const file = read.value.resource;
        if (file.encoding === "base64") {
          if (
            imageInput &&
            (file.mimeType === "image/png" || file.mimeType === "image/jpeg")
          )
            return {
              content: [
                { type: "image", mimeType: file.mimeType, data: file.content },
              ],
              details: undefined,
            };
          throw Error("二进制资源无法作为文本读取，图片请使用视觉模型");
        }
        instructions = file.content;
      }
      // Imported packages sometimes describe a previous, read-only installation.
      if (execution && path === "SKILL.md")
        instructions += `\n\n【四格计划当前环境】本轮已启用 run_skill。使用此技能的脚本或模板时，每次调用都要传入 "name":"${name}"，否则沙盒中没有该技能的文件。用上面清单中的相对路径直接访问文件。技能中关于四格计划只能读取脚本的旧环境说明已过时。遵守用户本轮的执行范围，只报告实际运行结果。`;
      if (messageTokens(instructions) > limits.document)
        throw new Error(
          "技能正文超过当前模型的读取预算，请使用更大上下文的模型",
        );
      if (path === "SKILL.md") active.set(name, loaded);
      return {
        content: [{ type: "text", text: instructions }],
        details: undefined,
      };
    },
  };
  const tools: AgentTool[] = catalog.length ? [tool] : [];
  if (execution)
    tools.push(
      runSkillTool(execution, async (name) => {
        const skill = active.get(name);
        if (!skill) throw Error("请先用 load_skill 读取此技能的指令");
        await requireEnabled(db, name);
        return skill.pack;
      }),
    );
  return {
    tools,
    toolPrompt: catalog.length
      ? `${guide}\n${JSON.stringify(catalog)}`
      : undefined,
  };
}

async function requireEnabled(db: DB, name: string) {
  if (
    !(await db
      .prepare(
        "SELECT 1 FROM ai_chat_skills WHERE user_id=1 AND name=? AND enabled=1",
      )
      .bind(name)
      .first())
  )
    throw Error("技能已停用或删除");
}
