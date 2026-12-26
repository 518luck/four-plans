import { errorFields, logger } from "../../shared/logger.ts";
import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  SKILL_PACKAGE_MAX_BYTES,
  SKILL_PACKAGE_MAX_FILES,
  type SkillPackage,
} from "../../shared/contracts.ts";

export const MAIN = "SKILL.md";
export const TEMPLATE = '---\nname: ""\ndescription: ""\n---\n\n';

// null denotes a folder. Only files are stored in the package.
type Content = string | Uint8Array;
export type SkillFiles = Map<string, Content | null>;

export function readContent(bytes: Uint8Array): Content {
  try {
    const value = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    if (!value.includes("\0")) return value;
  } catch {
    // Keep non-UTF-8 attachments byte-for-byte.
  }
  return bytes;
}

export function decodeContent(base64: string) {
  return readContent(
    Uint8Array.from(atob(base64), (char) => char.charCodeAt(0)),
  );
}

function encode(bytes: Uint8Array) {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 32768)
    binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
  return btoa(binary);
}

export function parentFolder(path: string) {
  return path.slice(0, path.lastIndexOf("/") + 1);
}

// Use the same trailing slash as parentFolder. The entry point stays first.
export function groupSkillFiles(files: SkillFiles) {
  const groups = new Map<string, string[]>([["", [MAIN]]]);
  for (const path of [...files.keys()].sort()) {
    if (path === MAIN) continue;
    const parent = parentFolder(path);
    if (!groups.has(parent)) groups.set(parent, []);
    groups.get(parent)!.push(path);
  }
  return groups;
}

export function isScript(path: string) {
  return (
    path.startsWith("scripts/") || /\.(py|[cm]?[jt]s|sh|ps1|rb)$/i.test(path)
  );
}

export function imageSource(path: string, bytes: Uint8Array) {
  const type = /\.(png|jpe?g|webp|gif)$/i.exec(path)?.[1].toLowerCase();
  if (type)
    return `data:image/${type === "jpg" ? "jpeg" : type};base64,${encode(bytes)}`;
}

export function addEntry(
  files: SkillFiles,
  path: string,
  content: Content | null,
) {
  const parts = path.split("/");
  if (
    !path ||
    path.length > 1024 ||
    /[\\\x00-\x1f]|^[a-z]:/i.test(path) ||
    parts.some((part) => !part || part === "." || part === "..")
  )
    throw new Error("请输入有效的相对路径，例如 references/style.md");
  if (parts.includes(MAIN))
    throw new Error("技能包只能在根目录有一个 SKILL.md");
  if (files.has(path)) throw new Error("已存在同名文件或文件夹");
  let parent = "";
  for (const part of parts.slice(0, -1)) {
    parent += part;
    if (files.has(parent) && files.get(parent) !== null)
      throw new Error("「" + parent + "」是文件，请换一个目录");
    files.set(parent, null);
    parent += "/";
  }
  files.set(path, content);
}

export function openPackage({ markdown, files }: SkillPackage): SkillFiles {
  const entries: SkillFiles = new Map([[MAIN, markdown]]);
  for (const { path, base64 } of files)
    addEntry(entries, path, decodeContent(base64));
  return entries;
}

export function removeEntry(files: SkillFiles, path: string) {
  if (path === MAIN) throw new Error("不能删除或重命名 SKILL.md");
  const result = new Map(files);
  for (const key of files.keys())
    if (key === path || key.startsWith(path + "/")) result.delete(key);
  return result;
}

export function moveEntry(files: SkillFiles, path: string, to: string) {
  if (to.startsWith(path + "/")) throw new Error("不能移动到自身目录中");
  const result = removeEntry(files, path);
  for (const [key, content] of files)
    if (key === path || key.startsWith(path + "/"))
      addEntry(result, to + key.slice(path.length), content);
  return result;
}

export function checkPackageSize(count: number, size: number) {
  if (count > SKILL_PACKAGE_MAX_FILES || size > SKILL_PACKAGE_MAX_BYTES)
    throw new Error("每个技能最多 256 个文件，合计不超过 6 MB");
}

export async function uploadEntries(
  files: SkillFiles,
  uploads: File[],
  directory: string,
  replace?: string,
) {
  const next = new Map(files);
  if (replace) {
    if (replace === MAIN || files.get(replace) == null || uploads.length !== 1)
      throw new Error("请选择一个附件进行替换");
    next.delete(replace);
  }
  let count = uploads.length;
  let size = uploads.reduce((sum, file) => sum + file.size, 0);
  const encoder = new TextEncoder();
  for (const content of next.values()) {
    if (content === null) continue;
    count++;
    size +=
      typeof content === "string"
        ? encoder.encode(content).length
        : content.length;
  }
  checkPackageSize(count, size);
  for (const file of uploads) {
    if (file.size > AI_CHAT_SKILL_FILE_MAX_BYTES)
      throw new Error(file.name + " 超过 1 MB");
    let bytes: ArrayBuffer;
    try {
      bytes = await file.arrayBuffer();
    } catch (error) {
      logger.warn({
        event: "skill.file_read_failed",
        ...errorFields(error, [file.name, file.webkitRelativePath]),
      });
      throw error;
    }
    addEntry(
      next,
      replace ?? directory + file.name,
      readContent(new Uint8Array(bytes)),
    );
  }
  return next;
}

export function packFiles(entries: SkillFiles): SkillPackage {
  const markdown = entries.get(MAIN);
  if (typeof markdown !== "string")
    throw new Error("需要 UTF-8 文本格式的 SKILL.md");
  const encoder = new TextEncoder();
  const files = [];
  let size = 0;
  for (const [path, content] of entries) {
    if (content === null) continue;
    const bytes =
      typeof content === "string" ? encoder.encode(content) : content;
    if (bytes.length > AI_CHAT_SKILL_FILE_MAX_BYTES)
      throw new Error(path + " 超过 1 MB");
    size += bytes.length;
    if (path !== MAIN) files.push({ path, base64: encode(bytes) });
    checkPackageSize(files.length + 1, size);
  }
  return { markdown, files };
}
