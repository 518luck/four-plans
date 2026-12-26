import {
  SKILL_ARCHIVE_MAX_BYTES,
  type AiChatSkillPreview,
  type SkillPage,
} from "../../shared/contracts";
import { unpackSkill } from "./skillPackage";
import { readBoundedBytes } from "./auth";
import { upstreamDetails, upstreamError } from "./upstream";
import { bad, HttpError } from "./domain";

const identifier = /^[a-z0-9][a-z0-9._-]{0,127}$/i;
const catalogBytes = 512 * 1024;

async function readMarket(
  url: URL,
  signal: AbortSignal,
  kind: "catalog" | "tree" | "archive",
) {
  const site =
    url.hostname === "clawhub.ai"
      ? "ClawHub"
      : url.hostname === "skills.sh"
        ? "skills.sh"
        : "GitHub";
  const timeout = AbortSignal.timeout(kind === "archive" ? 25_000 : 9_000);
  const archive = kind === "archive";
  const secrets = ["q", "cursor"].flatMap((key) =>
    url.searchParams.getAll(key),
  );
  let response: Response | undefined;
  try {
    response = await fetch(url, {
      signal: AbortSignal.any([signal, timeout]),
      redirect: "manual",
      headers: { "User-Agent": "Four-Plans" },
    });

    if (
      response.status === 429 ||
      (response.status === 403 &&
        response.headers.get("x-ratelimit-remaining") === "0")
    ) {
      const seconds = Number(response.headers.get("Retry-After"));
      const wait = seconds > 0 ? `${seconds} 秒后` : "稍后";
      throw new HttpError(
        429,
        `${site} 请求过于频繁，请${wait}重试`,
        "rate_limit",
        {
          ...(await upstreamError(response, secrets)),
          secrets,
          reason: "rate_limit",
        },
      );
    }
    if (
      (archive || kind === "tree") &&
      [403, 404, 409].includes(response.status)
    )
      throw new HttpError(
        404,
        kind === "tree"
          ? "无法读取 GitHub 公开仓库，请核对链接和分支"
          : "这项技能暂时无法获取，请核对来源和文件路径",
        "not_found",
        {
          ...(await upstreamError(response, secrets)),
          secrets,
          reason: "not_found",
        },
      );
    if (!response.ok)
      throw new HttpError(
        502,
        `暂时无法读取 ${site}，请稍后重试`,
        "upstream_unavailable",
        {
          ...(await upstreamError(response, secrets)),
          secrets,
          reason: "http_error",
        },
      );
    const bytes = await readBoundedBytes(
      response,
      archive
        ? site === "GitHub"
          ? 24 * 1024 * 1024
          : SKILL_ARCHIVE_MAX_BYTES
        : kind === "tree"
          ? 4 * 1024 * 1024
          : catalogBytes,
    );
    return { bytes, response, secrets };
  } catch (error) {
    const details = response && upstreamDetails(response, undefined, secrets);
    if (timeout.aborted)
      throw new HttpError(
        504,
        `连接 ${site} 超时，请重试`,
        "upstream_timeout",
        { ...details, secrets, reason: "timeout", cause: error },
      );
    if (error instanceof HttpError) {
      if (error.status === 413 && kind === "tree")
        throw new HttpError(
          400,
          "仓库目录太大，请粘贴具体的 SKILL.md 链接",
          "invalid",
          { cause: error },
        );
      if (error.status === 413 && archive)
        throw new HttpError(
          413,
          "在线压缩包过大，请将对应技能目录单独打包成 ZIP 导入",
          "invalid",
          { cause: error },
        );
      if ([429, 404, 502].includes(error.status)) throw error;
    }
    throw new HttpError(
      502,
      `暂时无法读取 ${site}，请稍后重试`,
      "upstream_unavailable",
      {
        ...details,
        secrets,
        reason: signal.aborted
          ? "client_aborted"
          : error instanceof HttpError
            ? error.reason
            : response === undefined
              ? "request_failed"
              : "read_failed",
        cause: error,
      },
    );
  }
}

function parseCatalog(
  { bytes, response, secrets }: Awaited<ReturnType<typeof readMarket>>,
  key: string,
) {
  const invalid = "技能目录返回的列表格式不正确";
  const body = new TextDecoder().decode(bytes);
  let data;
  try {
    data = JSON.parse(body);
  } catch (cause) {
    throw new HttpError(502, invalid, "upstream_error", {
      ...upstreamDetails(response, body, secrets),
      secrets,
      reason: "invalid_json",
      cause,
    });
  }
  const rows: unknown = data?.[key];
  if (!Array.isArray(rows))
    throw new HttpError(502, invalid, "upstream_error", {
      ...upstreamDetails(response, body, secrets),
      secrets,
      reason: "missing_list",
    });
  return { data, rows };
}

function validRepo(repo: string) {
  const parts = repo.split("/");
  return parts.length === 2 && parts.every((part) => identifier.test(part));
}

function validPath(path: string) {
  return (
    path.length <= 1024 &&
    /^(?:[^/]+\/)*SKILL\.md$/.test(path) &&
    !/[\\\x00-\x1f]/.test(path) &&
    !path.split("/").some((part) => part === "." || part === "..")
  );
}

async function skillPaths(repo: string, ref: string, signal: AbortSignal) {
  const url = new URL(
    `https://api.github.com/repos/${repo}/git/trees/${ref}?recursive=1`,
  );
  const { data, rows } = parseCatalog(
    await readMarket(url, signal, "tree"),
    "tree",
  );
  if (data.truncated) return bad("仓库目录太大，请粘贴具体的 SKILL.md 链接");
  return rows
    .filter(
      (row) =>
        row?.type === "blob" &&
        typeof row.path === "string" &&
        validPath(row.path),
    )
    .map((row): string => row.path);
}

async function discoverGitHub(
  link: string,
  signal: AbortSignal,
): Promise<SkillPage> {
  const invalid = "请粘贴 GitHub 公开仓库、技能目录或 SKILL.md 的 HTTPS 链接";
  let url: URL;
  let parts: string[];
  try {
    url = new URL(link);
    parts = url.pathname
      .slice(1)
      .replace(/\/$/, "")
      .split("/")
      .map(decodeURIComponent);
  } catch {
    return bad(invalid);
  }
  const raw = url.origin === "https://raw.githubusercontent.com";
  if (
    (!raw && url.origin !== "https://github.com") ||
    url.username ||
    url.password ||
    parts.some((s) => s.includes("/"))
  )
    return bad(invalid);
  const [owner, name, ...rest] = parts;
  const repo = `${owner}/${name ?? ""}`;
  const kind = raw ? "blob" : rest.shift();
  const ref = kind ? (rest.shift() ?? "") : "HEAD";
  const path = rest.join("/");
  if (
    !validRepo(repo) ||
    !identifier.test(ref) ||
    (kind && kind !== "tree" && kind !== "blob")
  )
    return bad(invalid);
  let paths: string[];
  if (kind === "blob") {
    if (!validPath(path)) return bad(invalid);
    paths = [path];
  } else {
    paths = (await skillPaths(repo, ref, signal)).filter(
      (p) => !path || p.startsWith(path + "/"),
    );
  }
  return {
    skills: paths.map((path) => ({
      reference: { source: "github", repo, ref, path },
      displayName: path.split("/").at(-2) ?? name,
      summary: path,
    })),
  };
}

export async function discoverSkills(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<SkillPage> {
  const source = params.get("source");
  const q = (params.get("q") ?? "").trim();
  const cursor = params.get("cursor") ?? "";
  const sort = params.get("sort") || "downloads";
  if (source === "github")
    return discoverGitHub(params.get("link") ?? "", signal);
  if (q.length > 100) return bad("搜索词不能超过 100 个字符");
  if (source === "skills.sh") {
    if (q && q.length < 2) return bad("skills.sh 搜索词至少需要 2 个字符");
    if (cursor && !/^\d{1,6}$/.test(cursor)) return bad("无效的页码");
    const view = sort === "trending" ? "trending" : "all-time";
    const url = new URL(
      q ? "search" : `skills/${view}/${cursor || 0}`,
      "https://skills.sh/api/",
    );
    if (q) {
      url.searchParams.set("q", q);
      url.searchParams.set("limit", "100");
    }
    const { data, rows } = parseCatalog(
      await readMarket(url, signal, "catalog"),
      "skills",
    );
    const skills: SkillPage["skills"] = [];
    for (const row of rows) {
      const { source: repo, skillId: slug, name, installs } = row ?? {};
      if (
        typeof repo !== "string" ||
        !(validRepo(repo) || (repo.includes(".") && identifier.test(repo))) ||
        typeof slug !== "string" ||
        !identifier.test(slug)
      )
        continue;
      skills.push({
        reference: { source, publisher: repo, slug },
        displayName: typeof name === "string" && name.trim() ? name : slug,
        summary: "",
        count: typeof installs === "number" ? installs : undefined,
      });
    }
    return {
      skills,
      nextCursor: !q && data.hasMore ? String(Number(cursor) + 1) : undefined,
    };
  }
  if (
    source !== "clawhub" ||
    !["downloads", "trending", "newest"].includes(sort)
  )
    return bad("无效的技能来源或排序");
  const url = new URL(q ? "search" : "skills", "https://clawhub.ai/api/v1/");
  if (q) url.searchParams.set("q", q);
  else {
    url.searchParams.set("sort", sort);
    if (cursor) url.searchParams.set("cursor", cursor);
    const category = params.get("category");
    if (category) url.searchParams.set("category", category);
  }
  url.searchParams.set("limit", q ? "60" : "24");
  url.searchParams.set("nonSuspiciousOnly", "true");
  const { data, rows } = parseCatalog(
    await readMarket(url, signal, "catalog"),
    q ? "results" : "items",
  );
  const skills: SkillPage["skills"] = [];
  for (const row of rows) {
    if (!row || (row.source && row.source !== "clawhub")) continue;
    const { ownerHandle: owner, slug, displayName, summary } = row;
    if (
      typeof owner !== "string" ||
      !identifier.test(owner) ||
      typeof slug !== "string" ||
      !identifier.test(slug)
    )
      continue;
    const count = row.stats?.downloads ?? row.downloads;
    skills.push({
      reference: { source, owner, slug },
      displayName:
        typeof displayName === "string" && displayName.trim()
          ? displayName
          : slug,
      summary: typeof summary === "string" ? summary : "",
      count: typeof count === "number" ? count : undefined,
    });
  }
  return {
    skills,
    nextCursor:
      !q && typeof data.nextCursor === "string" ? data.nextCursor : undefined,
  };
}

export async function previewSkill(
  params: URLSearchParams,
  signal: AbortSignal,
): Promise<AiChatSkillPreview> {
  const source = params.get("source");
  const slug = params.get("slug") ?? "";
  let url: URL;
  let path: string | undefined;
  if (source === "clawhub") {
    const owner = params.get("owner") ?? "";
    if (!identifier.test(owner) || !identifier.test(slug))
      return bad("请选择有效的 ClawHub 技能");
    url = new URL("https://clawhub.ai/api/v1/download");
    url.searchParams.set("slug", slug);
    url.searchParams.set("owner", owner);
  } else {
    const repo =
      params.get(source === "skills.sh" ? "publisher" : "repo") ?? "";
    if (!validRepo(repo)) return bad("无效的 GitHub 仓库");
    let ref = "HEAD";

    if (source === "skills.sh") {
      if (!identifier.test(slug)) return bad("无效的 skills.sh 技能");
      const paths = await skillPaths(repo, ref, signal);
      // A publisher prefix can be present only in the YAML name, e.g.
      // vercel-react-best-practices in skills/react-best-practices.
      let matches = paths.filter((p) => p.split("/").at(-2) === slug);
      if (!matches.length)
        matches = paths.filter(
          (p) =>
            (p === "SKILL.md" && paths.length === 1) ||
            slug.endsWith("-" + p.split("/").at(-2)),
        );
      if (matches.length !== 1)
        return bad(
          "无法唯一定位该技能，请从来源页复制 GitHub 的 SKILL.md 链接",
        );
      path = matches[0];
    } else if (source === "github") {
      ref = params.get("ref") ?? "";
      path = params.get("path") ?? "";
      if (!identifier.test(ref) || !validPath(path))
        return bad("无效的 GitHub 技能路径");
    } else return bad("无效的技能来源");
    url = new URL(`https://codeload.github.com/${repo}/zip/${ref}`);
  }
  const { bytes } = await readMarket(url, signal, "archive");
  const preview = unpackSkill(bytes, path);
  if (source === "skills.sh" && preview.name !== slug)
    return bad("文件中的技能名和 skills.sh 条目不一致，请从 GitHub 核对原文");
  return preview;
}
