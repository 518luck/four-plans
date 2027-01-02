import { Hono, type Context } from "hono";
import { zipSync, strToU8 } from "fflate";
import { input } from "../auth";
import { findSession } from "../aiChat";
import { HttpError, bad, text } from "../domain";
import type { ApiEnv } from "../http";
import { fetchOpenArtifacts, openArtifactsOrigin } from "../openArtifacts";
import {
  hostIdentityHeaders,
  loadHostSession,
  rememberHostCookies,
} from "../openArtifactsAuth";
import { currentUserIdentity } from "./account";
import { upstreamDetails, upstreamError } from "../upstream";
import { errorFields, logger } from "../../../shared/logger";
import {
  CHAT_HOST_ARTIFACT_DEFAULT_TITLES,
  CHAT_HOST_ARTIFACT_ID,
  CHAT_HOST_ARTIFACT_TITLE_MAX,
  isChatHostArtifactType,
  type ChatHostArtifact,
  type ChatHostArtifactArchive,
  type ChatHostArtifactType,
  type OpenArtifactsStatus,
} from "../../../shared/chatHostArtifacts";
import type { AiChatSessionSummary } from "../../../shared/contracts";

const base = "/sessions/:sessionId{[a-f0-9]{24}}/host-artifacts";
const item = `${base}/:artifactId`;
const archivePath = `${item}/archive`;
const archivesPath = `${item}/archives`;
const archiveItem = `${archivesPath}/:name`;
const ARCHIVE_PREFIX = "open-artifacts/archives/";
const ARCHIVE_PART_SIZE = 8 * 1024 * 1024;
const archivePrefix = (artifactId: string) => `${ARCHIVE_PREFIX}${artifactId}/`;

/**
 * R2 put needs a known length, but the Host streams its archive without a
 * content-length. Upload the untouched zip through multipart parts so large
 * artifacts never have to fit in Worker memory.
 */
async function storeArchive(
  bucket: R2Bucket,
  key: string,
  body: ReadableStream<Uint8Array>,
): Promise<R2Object> {
  const options = { httpMetadata: { contentType: "application/zip" } };
  const reader = body.getReader();
  const parts: R2UploadedPart[] = [];
  let upload: R2MultipartUpload | undefined;
  let buffer = new Uint8Array(ARCHIVE_PART_SIZE);
  let used = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      let offset = 0;
      while (offset < value.byteLength) {
        const size = Math.min(
          buffer.byteLength - used,
          value.byteLength - offset,
        );
        buffer.set(value.subarray(offset, offset + size), used);
        used += size;
        offset += size;
        if (used === ARCHIVE_PART_SIZE) {
          upload ??= await bucket.createMultipartUpload(key, options);
          parts.push(await upload.uploadPart(parts.length + 1, buffer));
          buffer = new Uint8Array(ARCHIVE_PART_SIZE);
          used = 0;
        }
      }
    }
    if (!upload) {
      if (!used) throw new Error("Host returned an empty archive");
      return await bucket.put(key, buffer.subarray(0, used), options);
    }
    if (used)
      parts.push(
        await upload.uploadPart(parts.length + 1, buffer.subarray(0, used)),
      );
    return await upload.complete(parts);
  } catch (error) {
    await reader.cancel().catch(() => {});
    await upload?.abort().catch(() => {});
    throw error;
  } finally {
    reader.releaseLock();
  }
}

function archiveName(stamp: string): string {
  return `${stamp.replace(/[-:.]/g, "")}-${crypto.randomUUID()}.zip`;
}

async function listArchiveObjects(bucket: R2Bucket, prefix: string) {
  const objects: R2Object[] = [];
  let cursor: string | undefined;
  do {
    const page = await bucket.list({
      prefix,
      ...(cursor ? { cursor } : {}),
      limit: 1000,
    });
    objects.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return objects;
}

interface ArtifactRow {
  artifact_id: string;
  session_id: string;
  type: ChatHostArtifactType;
  title: string;
  created_at: string;
  updated_at: string;
}

const columns = "artifact_id, session_id, type, title, created_at, updated_at";

function artifactOf(row: ArtifactRow): ChatHostArtifact {
  return {
    artifactId: row.artifact_id,
    sessionId: row.session_id,
    type: row.type,
    title: row.title,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function requireSession(
  c: Context<ApiEnv>,
): Promise<AiChatSessionSummary> {
  const session = await findSession(c.var.db, c.req.param("sessionId") ?? "");
  if (session?.space !== "chat")
    throw new HttpError(404, "会话不存在", "not_found");
  return session;
}

async function readArtifact(
  db: ApiEnv["Variables"]["db"],
  sessionId: string,
  artifactId: string,
) {
  const row = await db
    .prepare(
      `SELECT ${columns} FROM ai_chat_host_artifacts
       WHERE artifact_id = ? AND session_id = ? AND user_id = 1`,
    )
    .bind(artifactId, sessionId)
    .first<ArtifactRow>();
  return row ? artifactOf(row) : null;
}

async function requireArtifact(c: Context<ApiEnv>, sessionId: string) {
  const artifactId = c.req.param("artifactId") ?? "";
  if (!CHAT_HOST_ARTIFACT_ID.test(artifactId))
    throw new HttpError(404, "作品不存在", "not_found");
  const artifact = await readArtifact(c.var.db, sessionId, artifactId);
  if (!artifact) throw new HttpError(404, "作品不存在", "not_found");
  return artifact;
}

/** A new Host artifact: its type server scaffolds the type's starting files on first open. */
function artifactTypeOf(value: unknown): ChatHostArtifactType {
  if (isChatHostArtifactType(value)) return value;
  return bad("作品类型无效");
}

export function blankHostArtifactArchive(
  type: ChatHostArtifactType,
  title: string,
): Uint8Array {
  return zipSync(
    {
      "artifact/.artifact.json": strToU8(JSON.stringify({ type, title })),
    },
    // The Host's archive importer requires Unix regular-file attributes.
    { os: 3, attrs: 0o100644 << 16 },
  );
}

export const openArtifactsRoutes = new Hono<ApiEnv>();

openArtifactsRoutes.get("/open-artifacts", async (c) => {
  const status: OpenArtifactsStatus = {
    configured: false,
    available: false,
    signedIn: false,
    user: null,
  };
  if (!openArtifactsOrigin(c.env)) return c.json(status);
  status.configured = true;
  const now = new Date(c.env.TEST_NOW || Date.now()).toISOString();
  const user = await currentUserIdentity(c.var.db, c.req.raw, now);
  const sso =
    user &&
    c.env.OPEN_ARTIFACTS_PUBLIC_ORIGIN &&
    c.env.OPEN_ARTIFACTS_SSO_SECRET
      ? {
          user,
          headers: hostIdentityHeaders(user, c.env.OPEN_ARTIFACTS_SSO_SECRET),
          cookie: await loadHostSession(c.var.db, user.id),
        }
      : null;
  let setCookies: string[] = [];
  async function readMe() {
    const response = await fetchOpenArtifacts(
      c.req.raw,
      c.env,
      "/api/open-artifacts.auth.me",
      {},
      sso ? { headers: sso.headers, cookie: sso.cookie } : undefined,
    );
    const cookies = response.headers.getSetCookie();
    if (sso && cookies.length) {
      const stored = await rememberHostCookies(
        c.var.db,
        sso.user.id,
        cookies,
        now,
      );
      if (stored) sso.cookie = stored;
      setCookies = cookies.filter((value) => /^(?:__Host-)?oa_/.test(value));
    }
    if (!response.ok) {
      logger.warn({
        event: "open_artifacts.status_failed",
        configured: true,
        ...(user && { userId: user.id }),
        reason: "http_error",
        ...upstreamDetails(response, undefined),
      });
      return;
    }
    let me: {
      principal?: { kind?: unknown; name?: unknown };
    } | null;
    try {
      me = await response.json();
    } catch (cause) {
      logger.warn({
        event: "open_artifacts.status_invalid_json",
        configured: true,
        ...(user && { userId: user.id }),
        ...upstreamDetails(response, undefined),
        ...errorFields(cause),
      });
      status.available = true;
      status.signedIn = false;
      status.user = null;
      return;
    }
    status.available = true;
    status.signedIn = me?.principal?.kind === "user";
    status.user =
      status.signedIn && typeof me?.principal?.name === "string"
        ? me.principal.name
        : null;
  }
  try {
    await readMe();
  } catch (error) {
    // A stopped Host is reported to the entry as unavailable, not as signed out.
    logger.error({
      event: "open_artifacts.status_failed",
      configured: true,
      ...(user && { userId: user.id }),
      reason: "request_failed",
      ...errorFields(error),
    });
  }
  const answer = c.json(status);
  for (const cookie of setCookies) answer.headers.append("Set-Cookie", cookie);
  return answer;
});

export const chatHostArtifactsRoutes = new Hono<ApiEnv>();

chatHostArtifactsRoutes.get(base, async (c) => {
  const session = await requireSession(c);
  const type = new URL(c.req.url).searchParams.get("type");
  if (type !== null && !isChatHostArtifactType(type)) bad("作品类型无效");
  const { results } = await c.var.db
    .prepare(
      `SELECT ${columns} FROM ai_chat_host_artifacts
       WHERE session_id = ? AND user_id = 1 ${type ? "AND type = ?" : ""}
       ORDER BY updated_at DESC, rowid DESC`,
    )
    .bind(...(type ? [session.id, type] : [session.id]))
    .all<ArtifactRow>();
  return c.json({ artifacts: results.map(artifactOf) });
});

chatHostArtifactsRoutes.post(base, async (c) => {
  const session = await requireSession(c);
  const body = await input(c.req.raw, ["type", "title"], 4096);
  const type = artifactTypeOf(body.type);
  const title =
    text(body.title, "").trim() || CHAT_HOST_ARTIFACT_DEFAULT_TITLES[type];
  if (title.length > CHAT_HOST_ARTIFACT_TITLE_MAX)
    bad(`作品标题不能超过 ${CHAT_HOST_ARTIFACT_TITLE_MAX} 字`);
  return importArtifact(
    c,
    session,
    type,
    title,
    blankHostArtifactArchive(type, title) as BodyInit,
  );
});

async function importArtifact(
  c: Context<ApiEnv>,
  session: AiChatSessionSummary,
  type: ChatHostArtifactType,
  title: string,
  body: BodyInit,
) {
  if (!openArtifactsOrigin(c.env))
    throw new HttpError(503, "作品服务尚未配置", "open_artifacts_unconfigured");
  let response: Response;
  try {
    response = await fetchOpenArtifacts(
      c.req.raw,
      c.env,
      "/api/open-artifacts.artifacts.import",
      {
        method: "POST",
        headers: { "content-type": "application/zip" },
        body,
      },
    );
  } catch (cause) {
    throw new HttpError(
      502,
      "作品服务暂时不可用，请稍后重试",
      "open_artifacts_unavailable",
      { cause, reason: "host_unreachable" },
    );
  }
  if (
    response.status === 401 ||
    (response.status >= 300 && response.status < 400)
  )
    throw new HttpError(
      401,
      "请先登录 Open Artifacts 作品服务",
      "open_artifacts_login_required",
    );
  if (!response.ok) {
    const upstream = await upstreamError(response);
    throw new HttpError(
      502,
      "创建作品失败，请稍后重试",
      "open_artifacts_failed",
      { ...upstream, reason: "create_failed" },
    );
  }
  const made = (await response.json().catch(() => null)) as {
    id?: unknown;
    title?: unknown;
  } | null;
  if (typeof made?.id !== "string" || !CHAT_HOST_ARTIFACT_ID.test(made.id))
    throw new HttpError(
      502,
      "创建作品失败，请稍后重试",
      "open_artifacts_failed",
      { reason: "invalid_artifact_id" },
    );
  const savedTitle =
    typeof made.title === "string" && made.title.trim()
      ? made.title.trim().slice(0, CHAT_HOST_ARTIFACT_TITLE_MAX)
      : title;
  const stamp = c.var.stamp;
  const inserted = await c.var.db
    .prepare(
      `INSERT OR IGNORE INTO ai_chat_host_artifacts
         (artifact_id, session_id, user_id, type, title, created_at, updated_at)
       VALUES (?, ?, 1, ?, ?, ?, ?)`,
    )
    .bind(made.id, session.id, type, savedTitle, stamp, stamp)
    .run();
  if (!inserted.meta.changes)
    throw new HttpError(409, "作品已经关联到其他会话", "conflict");
  const artifact: ChatHostArtifact = {
    artifactId: made.id,
    sessionId: session.id,
    type,
    title: savedTitle,
    createdAt: stamp,
    updatedAt: stamp,
  };
  return c.json({ artifact }, 201);
}

chatHostArtifactsRoutes.get(item, async (c) => {
  const session = await requireSession(c);
  return c.json({ artifact: await requireArtifact(c, session.id) });
});

chatHostArtifactsRoutes.patch(item, async (c) => {
  const session = await requireSession(c);
  const artifact = await requireArtifact(c, session.id);
  const body = await input(c.req.raw, ["title"], 4096);
  const title = text(body.title).trim();
  if (!title || title.length > CHAT_HOST_ARTIFACT_TITLE_MAX)
    bad(`作品标题不能超过 ${CHAT_HOST_ARTIFACT_TITLE_MAX} 字`);
  const stamp = c.var.stamp;
  await c.var.db
    .prepare(
      `UPDATE ai_chat_host_artifacts SET title = ?, updated_at = ?
       WHERE artifact_id = ? AND session_id = ? AND user_id = 1`,
    )
    .bind(title, stamp, artifact.artifactId, session.id)
    .run();
  return c.json({
    artifact: {
      ...artifact,
      title,
      updatedAt: stamp,
    } satisfies ChatHostArtifact,
  });
});

chatHostArtifactsRoutes.post(archivePath, async (c) => {
  const session = await requireSession(c);
  const artifact = await requireArtifact(c, session.id);
  let response: Response;
  try {
    response = await fetchOpenArtifacts(
      c.req.raw,
      c.env,
      `/api/open-artifacts.artifact.archive?id=${encodeURIComponent(artifact.artifactId)}`,
      { method: "GET" },
    );
  } catch (cause) {
    throw new HttpError(
      502,
      "归档服务暂时不可用，请稍后重试",
      "open_artifacts_unavailable",
      { cause, reason: "archive_host_unreachable" },
    );
  }
  if (
    response.status === 401 ||
    (response.status >= 300 && response.status < 400)
  )
    throw new HttpError(
      401,
      "请先登录 Open Artifacts 作品服务",
      "open_artifacts_login_required",
    );
  if (response.status === 403)
    throw new HttpError(403, "没有归档该作品的权限", "not_granted");
  if (response.status === 404)
    throw new HttpError(404, "Host 中不存在该作品", "not_found");
  if (!response.ok) {
    const upstream = await upstreamError(response);
    throw new HttpError(
      502,
      "归档作品失败，请稍后重试",
      "host_artifact_archive_failed",
      { ...upstream, reason: "archive_export_failed" },
    );
  }
  const contentType = response.headers
    .get("content-type")
    ?.split(";")[0]
    .trim()
    .toLowerCase();
  if (contentType !== "application/zip" || !response.body) {
    const body = await response.text().catch(() => undefined);
    throw new HttpError(
      502,
      "Host 未返回作品归档，请稍后重试",
      "host_artifact_archive_failed",
      {
        ...upstreamDetails(response, body),
        reason: "archive_not_zip",
      },
    );
  }
  const name = archiveName(c.var.stamp);
  const key = archivePrefix(artifact.artifactId) + name;
  let stored: R2Object;
  try {
    stored = await storeArchive(c.env.FILES, key, response.body);
  } catch (cause) {
    throw new HttpError(
      502,
      "归档写入私有 R2 失败，请稍后重试",
      "host_artifact_archive_failed",
      { cause, reason: "archive_store_failed" },
    );
  }
  const archive: ChatHostArtifactArchive = {
    name,
    size: stored.size,
    etag: stored.etag,
    uploaded: stored.uploaded.toISOString(),
  };
  return c.json({ archive }, 201);
});

chatHostArtifactsRoutes.get(archivesPath, async (c) => {
  const session = await requireSession(c);
  const artifact = await requireArtifact(c, session.id);
  const prefix = archivePrefix(artifact.artifactId);
  const objects = await listArchiveObjects(c.env.FILES, prefix);
  const archives: ChatHostArtifactArchive[] = objects
    .map((object) => ({
      name: object.key.slice(prefix.length),
      size: object.size,
      etag: object.etag,
      uploaded: object.uploaded.toISOString(),
    }))
    .sort((a, b) => b.name.localeCompare(a.name));
  return c.json({ archives });
});

async function readArchive(c: Context<ApiEnv>) {
  const session = await requireSession(c);
  const artifact = await requireArtifact(c, session.id);
  const name = c.req.param("name") ?? "";
  if (!/^[0-9A-Za-z._-]+\.zip$/.test(name) || name.includes(".."))
    throw new HttpError(404, "归档不存在", "not_found");
  const object = await c.env.FILES.get(
    archivePrefix(artifact.artifactId) + name,
  );
  if (!object) throw new HttpError(404, "归档不存在", "not_found");
  return { session, artifact, object, name };
}

chatHostArtifactsRoutes.post(archiveItem + "/restore", async (c) => {
  const { session, artifact, object } = await readArchive(c);
  return importArtifact(c, session, artifact.type, artifact.title, object.body);
});

chatHostArtifactsRoutes.get(archiveItem, async (c) => {
  const { artifact, object, name } = await readArchive(c);
  const label =
    (artifact.title || artifact.type)
      .replace(/[\\/:*?"<>|\u0000-\u001f\u007f]+/g, "_")
      .trim()
      .slice(0, 80) || "archive";
  return new Response(object.body, {
    headers: {
      "content-type": "application/zip",
      "content-disposition": `attachment; filename="archive.zip"; filename*=UTF-8''${encodeURIComponent(label + "-" + name)}`,
      "cache-control": "no-store",
    },
  });
});
