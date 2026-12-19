import { unzipSync, zipSync } from "fflate";
import { isMap, isScalar, parseDocument } from "yaml";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  SKILL_PACKAGE_MAX_BYTES,
  SKILL_PACKAGE_MAX_FILES,
  type AiChatSkillPreview,
  type SkillFile,
  type SkillPackage,
} from "../../shared/contracts";
import { bad, HttpError } from "./domain";

export function splitSkillMarkdown(markdown: string) {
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

export function parseSkillMarkdown(markdown: string) {
  if (
    new TextEncoder().encode(markdown).byteLength > AI_CHAT_SKILL_FILE_MAX_BYTES
  )
    throw new HttpError(413, "SKILL.md 超过 1 MB");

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

  function optional(key: string) {
    const value = document.get(key);
    if (value == null) return undefined;
    if (typeof value !== "string" || !value.trim())
      return bad(`${key} 需要填写文本`);
    return value.trim();
  }
  const compatibility = optional("compatibility");
  if (compatibility && [...compatibility].length > 500)
    return bad("compatibility 不能超过 500 个字符");
  // Preserve vendor-specific extensions in the original YAML. Only expose
  // standard string pairs as display metadata.
  const extra = document.get("metadata");
  const metadata: Record<string, string> | undefined = isMap(extra)
    ? Object.fromEntries(
        extra.items.flatMap(({ key, value }) =>
          isScalar(key) &&
          isScalar(value) &&
          typeof key.value === "string" &&
          typeof value.value === "string"
            ? [[key.value, value.value]]
            : [],
        ),
      )
    : undefined;
  return {
    name,
    description,
    metadata,
    compatibility,
    license: optional("license"),
    allowedTools: optional("allowed-tools"),
  };
}

function checkFile(path: string, size: number) {
  if (
    !path ||
    path.length > 1024 ||
    /[\\\x00-\x1f]|^[a-z]:/i.test(path) ||
    path.split("/").some((part) => !part || part === "." || part === "..")
  )
    return bad("技能包包含无效的相对路径");
  if (size > AI_CHAT_SKILL_FILE_MAX_BYTES)
    throw new HttpError(413, `${path} 超过 1 MB`);
}

function checkPackage(count: number, bytes: number) {
  if (count > SKILL_PACKAGE_MAX_FILES || bytes > SKILL_PACKAGE_MAX_BYTES)
    throw new HttpError(413, "每个技能最多 256 个文件，解压后合计不超过 6 MB");
}

type SkillRename = { from: string; to: string };

function renameReferences(bytes: Uint8Array, { from, to }: SkillRename) {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
      bytes,
    );
  } catch {
    return bytes;
  }
  if (text.includes("\0") || !text.includes(from)) return bytes;

  // Match whole identifiers, including Unicode names. A common word like
  // "report" needs an explicit reference so ordinary prose stays intact.
  const tokens =
    /(\$|\bskills\/|\bskill:\/\/|\b(?:skill|skill_name|skill-name|skillName|name)["']?\s*[:=]\s*)?([\p{L}\p{M}\p{N}_-]+)/gu;
  const updated = text.replace(tokens, (match, prefix, id, offset) => {
    if (id !== from) return match;
    const before = text[offset - 1];
    const end = offset + match.length;
    const after = text[end];
    if (prefix === "skills/" && after === ".") return match;
    if (prefix) return prefix + to;
    if (before === after && "'\"`".includes(before)) return to;
    if (text.startsWith("/SKILL.md", end)) return to;
    // Keep references to actual attachments such as references/report-pro.md.
    if (before === "/" || before === "." || after === "/") return match;
    if (after === "." && /[\p{L}\p{N}]/u.test(text[end + 1] ?? ""))
      return match;
    return from.includes("-") ? to : match;
  });
  return updated === text ? bytes : new TextEncoder().encode(updated);
}

// The client sends the reviewed files back. Enforce package limits again on write.
export function validateFiles(
  markdown: string,
  input: unknown = [],
  rename?: SkillRename,
): SkillFile[] {
  if (!Array.isArray(input)) return bad("技能文件列表格式不正确");
  const paths = new Set(["SKILL.md"]);
  let size = new TextEncoder().encode(markdown).length;
  return input.map((entry) => {
    const { path, base64 } = entry ?? {};
    if (
      typeof path !== "string" ||
      typeof base64 !== "string" ||
      path.endsWith("/SKILL.md") ||
      paths.has(path)
    )
      return bad("技能包包含重复或无效的文件");
    paths.add(path);
    let bytes: Uint8Array;
    try {
      bytes = Uint8Array.fromBase64(base64, {
        lastChunkHandling: "strict",
      });
    } catch {
      return bad("技能附件内容格式不正确");
    }
    if (base64.length !== 4 * Math.ceil(bytes.length / 3))
      return bad("技能附件内容格式不正确");
    checkFile(path, bytes.length);
    const updated = rename ? renameReferences(bytes, rename) : bytes;
    if (updated !== bytes) checkFile(path, updated.length);
    size += updated.length;
    checkPackage(paths.size, size);
    return { path, base64: updated === bytes ? base64 : updated.toBase64() };
  });
}

export function previewMarkdown(bytes: Uint8Array): AiChatSkillPreview {
  let markdown: string;
  try {
    markdown = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
  } catch {
    return bad("SKILL.md 必须是 UTF-8 文本");
  }
  return { ...parseSkillMarkdown(markdown), markdown, files: [] };
}

// GitHub archives add a repository wrapper. Only inflate files in the selected directory.
export function unpackSkill(
  bytes: Uint8Array,
  githubPath?: string,
): AiChatSkillPreview {
  let total = 0;
  const selected = new Map<string, number>();
  let entries: Record<string, Uint8Array>;
  const folder = githubPath?.slice(0, -"SKILL.md".length);
  try {
    entries = unzipSync(bytes, {
      filter({ name, originalSize, size, compression }) {
        if (
          name.endsWith("/") ||
          name.startsWith("__MACOSX/") ||
          name.split("/").at(-1) === ".DS_Store"
        )
          return false;
        if (
          folder !== undefined &&
          !name.slice(name.indexOf("/") + 1).startsWith(folder)
        )
          return false;
        if (
          selected.has(name) ||
          name === "__proto__" ||
          (compression === 0 && size !== originalSize)
        )
          return bad("ZIP 内存在重复或损坏的文件");
        checkFile(name, originalSize);
        total += originalSize;
        selected.set(name, originalSize);
        checkPackage(selected.size, total);
        return true;
      },
    });
  } catch (error) {
    if (error instanceof HttpError) throw error;
    return bad("无法解压技能包，请检查 ZIP 文件");
  }
  const names = [...selected.keys()];
  const roots = names.filter(
    (name) => name === "SKILL.md" || name.endsWith("/SKILL.md"),
  );
  if (roots.length !== 1)
    return bad("请选择仅包含一个 SKILL.md 的技能目录或 ZIP");
  const root = roots[0];
  if (
    githubPath !== undefined &&
    root.slice(root.indexOf("/") + 1) !== githubPath
  )
    return bad("仓库中未找到所选的 SKILL.md");
  const prefix = root.slice(0, -"SKILL.md".length);
  if (
    names.some(
      (name) =>
        !name.startsWith(prefix) ||
        entries[name]?.length !== selected.get(name),
    )
  )
    return bad("请将所有技能文件放在 SKILL.md 所在目录内，并检查文件是否完整");
  const preview = previewMarkdown(entries[root]);
  preview.directory = (githubPath ?? root).split("/").at(-2);
  preview.files = names
    .filter((name) => name !== root)
    .map((name) => ({
      path: name.slice(prefix.length),
      base64: entries[name].toBase64(),
    }));
  return preview;
}

export function downloadSkill({
  name,
  markdown,
  files,
}: SkillPackage & { name: string }) {
  const data: Record<string, Uint8Array> = {
    [`${name}/SKILL.md`]: new TextEncoder().encode(markdown),
  };
  for (const { path, base64 } of files)
    data[`${name}/${path}`] = Uint8Array.fromBase64(base64);
  const zip = zipSync(data, { level: 0 });
  return new Response(zip, {
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(name)}.zip`,
      "Cache-Control": "no-store",
    },
  });
}
