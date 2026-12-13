import {
  AI_CHAT_SKILL_FILE_MAX_BYTES,
  type AiChatSkillPreview,
  type ClawHubSkill,
} from "../../shared/contracts";
import { parseSkillMarkdown } from "./aiChatSkills";
import { readBoundedText } from "./auth";
import { bad, HttpError } from "./domain";

const identifier = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const catalogBytes = 512 * 1024;

async function readClawHub(
  url: URL,
  signal: AbortSignal,
  kind: "catalog" | "file",
) {
  const timeout = AbortSignal.timeout(9_000);
  const file = kind === "file";
  try {
    const response = await fetch(url, {
      signal: AbortSignal.any([signal, timeout]),
      redirect: "manual",
    });
    if (response.status === 429) {
      const seconds = Number(response.headers.get("Retry-After"));
      const wait = seconds > 0 ? `${seconds} 秒后` : "稍后";
      throw new HttpError(
        429,
        `ClawHub 请求过于频繁，请${wait}重试`,
        "rate_limit",
      );
    }
    if (file && [403, 404, 409].includes(response.status))
      throw new HttpError(
        404,
        "这项技能暂时无法获取，请试试其他技能",
        "not_found",
      );
    if (!response.ok) throw new Error();
    return await readBoundedText(
      response,
      file ? AI_CHAT_SKILL_FILE_MAX_BYTES : catalogBytes,
    );
  } catch (error) {
    if (timeout.aborted)
      throw new HttpError(504, "连接 ClawHub 超时，请重试", "upstream_timeout");
    if (error instanceof HttpError) {
      if (error.status === 413 && file)
        throw new HttpError(413, "SKILL.md 超过 64 KB");
      if (error.status === 429 || error.status === 404) throw error;
    }
    throw new HttpError(
      502,
      "暂时无法读取 ClawHub，请稍后重试",
      "upstream_unavailable",
    );
  }
}

export async function discoverSkills(query: string, signal: AbortSignal) {
  const q = query.trim();
  if (q.length > 100) return bad("搜索词不能超过 100 个字符");
  const url = new URL(q ? "search" : "skills", "https://clawhub.ai/api/v1/");
  if (q) url.searchParams.set("q", q);
  else url.searchParams.set("sort", "downloads");
  url.searchParams.set("limit", "12");
  url.searchParams.set("nonSuspiciousOnly", "true");

  const body = await readClawHub(url, signal, "catalog");
  let rows: unknown;
  try {
    rows = JSON.parse(body)?.[q ? "results" : "items"];
    if (!Array.isArray(rows)) throw new Error();
  } catch {
    throw new HttpError(
      502,
      "ClawHub 返回的技能列表格式不正确",
      "upstream_error",
    );
  }

  const skills: ClawHubSkill[] = [];
  for (const row of rows) {
    // 搜索还会返回其他目录的条目，不能通过 ClawHub 文件接口读取。
    if (!row || (row.source && row.source !== "clawhub")) continue;
    const { ownerHandle: owner, slug, displayName, summary } = row;
    if (
      typeof owner !== "string" ||
      !identifier.test(owner) ||
      typeof slug !== "string" ||
      !identifier.test(slug)
    )
      continue;
    skills.push({
      owner,
      slug,
      displayName:
        typeof displayName === "string" && displayName.trim()
          ? displayName
          : slug,
      summary: typeof summary === "string" ? summary : "",
    });
  }
  return { skills };
}

export async function previewSkill(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<AiChatSkillPreview> {
  const owner = params.get("owner") ?? "";
  const slug = params.get("slug") ?? "";
  if (!identifier.test(owner) || !identifier.test(slug))
    return bad("请选择有效的 ClawHub 技能");
  const url = new URL(`https://clawhub.ai/api/v1/skills/${slug}/file`);
  url.searchParams.set("owner", owner);
  url.searchParams.set("path", "SKILL.md");
  const markdown = await readClawHub(url, signal, "file");
  const { name } = parseSkillMarkdown(markdown);
  return { name, markdown };
}
