import type { ChatTurn } from "./chatSessions/turn";
import {
  artifactLinks,
  saveArtifacts,
  saveSpills,
  type Artifact,
} from "./chatArtifacts";
import type { Env } from "./http";
import { fileKind } from "../../shared/chatAttachments.mjs";
import { errorFields, logger } from "../../shared/logger";
import {
  attachmentColumns,
  parseAttachments,
  type PendingFile,
  fileInfo,
  saveAttachments,
} from "./chatAttachments";
import {
  replyThinking,
  replyToolCalls,
  type TraceFrame,
  type TracePage,
  type TraceRun,
} from "../../shared/trajectory";
import { createTrajectory } from "./chatTrajectory";
import type {
  AiChatMessage,
  PlanProposal,
  Task,
  AiChatSendResponse,
  AiChatSessionDetail,
  AiChatSessionPage,
  AiChatSessionSummary,
  AiChatSpace,
} from "../../shared/contracts";
import { insertTask } from "./tasks";
import { insertTag } from "./tags";
import type { BoardTurn } from "./boardTools";
import { randomToken } from "./auth";
import { beijingDate } from "../../shared/planDates.mjs";
import { beijingTime } from "../../shared/chatSchedule.mjs";
import { productPages, type ProductPage } from "../../shared/productContext";
import { bad, boolean, HttpError, text } from "./domain";
import { featureModel } from "../../shared/modelDefaults.mjs";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { loadLlmProviders, requireLlmProvider, selectLlmProvider } from "./llm";
import { readChatMessage, turnUsage, type ChatMessageRow } from "./chatUsage";
import { generateChatTitle } from "./chatTitle";
import { listChatTools } from "./chatTools";
import { createChatModel } from "./chatModel";
import { AgentError } from "./agent/messages";
import { runAgent } from "./agent/loop";
import { prepareChatAgent, type ChatAnswer } from "./chatAgent";
import { chatExtensions } from "./chatExtensions";
import { ensureHostMcpToken } from "./openArtifactsAuth";
import {
  hostArtifactBindingStatement,
  type HostArtifactBinding,
} from "./chatArtifacts/agent/guard";
import { requireAiChatRole, resolveChatRole } from "./aiChatRoles";
import { loadChatContext } from "./chatCompaction";
import { resolveOpening } from "./chatOpening";
import { mascotSessionId } from "./mascotConversation";
import { globalTextModel, loadMascotSettings } from "./assistant";

type DB = Pick<D1Database, "prepare" | "batch">;
type SessionRow = Omit<AiChatSessionSummary, "includeContext" | "pinned"> & {
  includeContext: number;
  pinned: number;
};

const SESSION_COLUMNS = `id, title, pinned, persona, provider_id AS providerId, model, space,
  include_context AS includeContext, created_at AS createdAt, updated_at AS updatedAt`;
const SESSION_FILTER = "id = ? AND user_id = 1";
const FINISHED_SENDS = `SELECT id, 'cancelled' AS state FROM ai_chat_cancelled_sends
  UNION ALL SELECT id, 'already_completed' AS state FROM ai_chat_messages`;
const SEND_PENDING = `NOT EXISTS (SELECT 1 FROM (${FINISHED_SENDS}) WHERE id = ?)`;

function sessionSummary(row: SessionRow): AiChatSessionSummary {
  return {
    ...row,
    pinned: Boolean(row.pinned),
    includeContext: Boolean(row.includeContext),
  };
}

function missingSession(): never {
  throw new HttpError(404, "聊天会话不存在", "not_found");
}

export async function findSession(db: DB, id: string) {
  const row = await db
    .prepare(
      `SELECT ${SESSION_COLUMNS} FROM ai_chat_sessions WHERE ${SESSION_FILTER}`,
    )
    .bind(id)
    .first<SessionRow>();
  return row ? sessionSummary(row) : null;
}

export async function chatSummaries(db: DB, ids: string[]) {
  if (!ids.length) return new Map<string, AiChatSessionSummary>();
  const { results } = await db
    .prepare(
      `SELECT ${SESSION_COLUMNS} FROM ai_chat_sessions WHERE user_id=1 AND id IN (SELECT value FROM json_each(?))`,
    )
    .bind(JSON.stringify(ids))
    .all<SessionRow>();
  return new Map(results.map((row) => [row.id, sessionSummary(row)]));
}

export async function findChatReply(db: DB, id: string) {
  const row = await db
    .prepare(
      "SELECT session_id AS sessionId, created_at AS createdAt FROM ai_chat_messages WHERE id=? AND role='assistant'",
    )
    .bind(id)
    .first<{ sessionId: string; createdAt: string }>();
  return (
    row && { sessionId: row.sessionId, startedAt: Date.parse(row.createdAt) }
  );
}

async function requireSession(db: DB, id: string) {
  return (await findSession(db, id)) ?? missingSession();
}

export function boundedText(value: unknown, max: number, label: string) {
  const result = text(value).trim();
  if (!result || [...result].length > max) bad(`${label}需为 1–${max} 字`);
  return result;
}

function chatOptions(body: Record<string, unknown>) {
  return {
    persona: body.persona === undefined ? null : text(body.persona),
    providerId:
      body.providerId === undefined ? null : text(body.providerId).trim(),
    model: body.model === undefined ? null : text(body.model).trim(),
    includeContext:
      body.includeContext === undefined ? null : boolean(body.includeContext),
  };
}

function chatSpace(value: unknown): AiChatSpace {
  if (value === "chat" || value === "mascot") return value;
  return bad("请选择有效的聊天空间");
}

function chatPage(value: unknown): ProductPage {
  if (typeof value === "string" && Object.hasOwn(productPages, value))
    return value as ProductPage;
  return bad("提问页面无效");
}

const SEARCH_LIMIT = 80;
const SNIPPET_BEFORE = 8;
const SNIPPET_MAX = 56;

function lowerAscii(value: string) {
  return value.replace(/[A-Z]/g, (char) => char.toLowerCase());
}

function matchSnippet(content: string, term: string) {
  const text = content.replace(/\s+/g, " ").trim();
  const folded = lowerAscii(text);
  // 与 SQLite 的 lower() 一致，只折叠英文大小写。
  const index = folded.indexOf(lowerAscii(term.replace(/\s+/g, " ")));
  if (index < 0) return null;
  const chars = [...text];
  const hit = [...folded.slice(0, index)].length;
  const from = Math.max(0, hit - SNIPPET_BEFORE);
  const to = Math.min(chars.length, from + SNIPPET_MAX);
  return `${from > 0 ? "…" : ""}${chars.slice(from, to).join("")}${to < chars.length ? "…" : ""}`;
}

export async function listAiChatSessions(
  db: DB,
  space: string | null,
  cursor: string | null,
  excluded: string[] = [],
  query: string | null = null,
): Promise<AiChatSessionPage> {
  const selectedSpace = chatSpace(space);
  const term = query === null ? "" : query.trim();
  if ([...term].length > SEARCH_LIMIT) bad("搜索关键词需为 1–80 字");
  const searching = term.length > 0;
  const pageSize = 100;
  const position = cursor?.match(
    /^([01])~(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)~([1-9]\d*)$/,
  );
  if (
    cursor !== null &&
    (!position || !Number.isSafeInteger(Number(position[3])))
  )
    bad("聊天历史游标无效");
  const boundary = position
    ? "AND (pinned, updated_at, rowid) < (?, ?, ?)"
    : "";
  const boundaryParams = position
    ? [Number(position[1]), position[2], Number(position[3])]
    : [];
  const matchColumns = searching
    ? `, (SELECT content FROM ai_chat_messages AS message
         WHERE message.session_id = ai_chat_sessions.id
           AND instr(lower(message.content), lower(?)) > 0
         ORDER BY message.created_at, message.rowid LIMIT 1) AS matchContent`
    : "";
  const matchFilter = searching
    ? `AND (instr(lower(title), lower(?)) > 0 OR EXISTS (
         SELECT 1 FROM ai_chat_messages AS message
         WHERE message.session_id = ai_chat_sessions.id
           AND instr(lower(message.content), lower(?)) > 0))`
    : "";
  const parameters = [
    ...(searching ? [term] : []),
    selectedSpace,
    JSON.stringify(excluded),
    ...boundaryParams,
    ...(searching ? [term, term] : []),
  ];
  const { results } = await db
    .prepare(
      `SELECT ${SESSION_COLUMNS}, rowid AS rowNumber${matchColumns} FROM ai_chat_sessions
       WHERE user_id = 1 AND space = ? AND id NOT IN (SELECT value FROM json_each(?)) ${boundary} ${matchFilter}
       ORDER BY pinned DESC, updated_at DESC, rowid DESC LIMIT ?`,
    )
    .bind(...parameters, pageSize + 1)
    .all<SessionRow & { rowNumber: number; matchContent?: string | null }>();
  const last = results[pageSize - 1];
  return {
    sessions: results
      .slice(0, pageSize)
      .map(({ rowNumber, matchContent, ...row }) => {
        const summary = sessionSummary(row);
        const match =
          matchContent == null ? null : matchSnippet(matchContent, term);
        return match === null ? summary : { ...summary, match };
      }),
    nextCursor:
      results.length > pageSize
        ? `${last.pinned}~${last.updatedAt}~${last.rowNumber}`
        : null,
  };
}

export async function getAiChatSession(
  db: DB,
  id: string,
): Promise<AiChatSessionDetail> {
  const session = await requireSession(db, id);
  const { results: messages } = await db
    .prepare(
      `SELECT id, role, content, model, usage_json, proposal_json, created_at AS createdAt, ${attachmentColumns},
        (SELECT json_group_array(json_object(
            'id', item.value ->> '$.id', 'kind', item.value ->> '$.kind',
            'state', item.value ->> '$.state', 'thinking', item.value ->> '$.thinking',
            'thinkingDurationMs', item.value ->> '$.thinkingDurationMs',
            'skillName', item.value ->> '$.skillName', 'toolName', item.value ->> '$.toolName',
            'toolLabel', item.value ->> '$.toolLabel', 'args', item.value ->> '$.args',
            'replyOffset', item.value ->> '$.replyOffset') ORDER BY item.key)
         FROM ai_chat_trajectories AS t, json_each(t.records_json) AS item
         WHERE t.assistant_message_id = message.id
           AND (item.value ->> '$.kind' = 'tool' OR
                (item.value ->> '$.kind' = 'message' AND item.value ->> '$.state' = 'complete'
                 AND trim(item.value ->> '$.thinking') <> ''))) AS reply_records_json
      FROM ai_chat_messages AS message WHERE session_id = ? ORDER BY created_at, rowid`,
    )
    .bind(id)
    .all<ChatMessageRow>();
  return { session, messages: messages.map(readChatMessage) };
}

export async function updateAiChatSession(
  db: DB,
  id: string,
  body: Record<string, unknown>,
  stamp: string,
): Promise<AiChatSessionSummary> {
  const title =
    body.title === undefined ? null : boundedText(body.title, 80, "标题");
  const pinned =
    body.pinned === undefined ? null : Number(boolean(body.pinned));
  const pinOnly = pinned !== null && Object.keys(body).length === 1;
  const { persona, providerId, model, includeContext } = chatOptions(body);
  if (persona) await requireAiChatRole(db, persona);
  if (providerId !== null || model !== null) {
    const session = await requireSession(db, id);
    const binding = {
      providerId: providerId ?? session.providerId,
      model: model ?? session.model,
    };
    if (binding.providerId || binding.model)
      await requireLlmProvider(db, binding);
  }
  const row = await db
    .prepare(
      `UPDATE ai_chat_sessions SET
      title = COALESCE(?, title), persona = COALESCE(?, persona),
      provider_id = COALESCE(?, provider_id), model = COALESCE(?, model),
      include_context = COALESCE(?, include_context), pinned = COALESCE(?, pinned),
      updated_at = CASE WHEN ? THEN updated_at ELSE MAX(updated_at, ?) END
      WHERE ${SESSION_FILTER} RETURNING ${SESSION_COLUMNS}`,
    )
    .bind(
      title,
      persona,
      providerId,
      model,
      includeContext === null ? null : Number(includeContext),
      pinned,
      Number(pinOnly),
      stamp,
      id,
    )
    .first<SessionRow>();
  return row ? sessionSummary(row) : missingSession();
}

export async function deleteAiChatSession(db: DB, id: string): Promise<void> {
  const result = await db
    .prepare(`DELETE FROM ai_chat_sessions WHERE ${SESSION_FILTER}`)
    .bind(id)
    .run();
  if (!result.meta.changes) missingSession();
}

export async function cancelAiChatSend(
  db: DB,
  id: string,
  now: Date,
): Promise<void> {
  const expiresAt = new Date(now.getTime() + 120_000).toISOString();
  const [, stopped] = await db.batch([
    db
      .prepare("DELETE FROM ai_chat_cancelled_sends WHERE expires_at <= ?")
      .bind(now.toISOString()),
    db
      .prepare(
        `INSERT INTO ai_chat_cancelled_sends (id, expires_at)
         SELECT ?1, ?2 WHERE NOT EXISTS (SELECT 1 FROM ai_chat_messages WHERE id = ?1)
         ON CONFLICT(id) DO UPDATE SET expires_at = excluded.expires_at
         RETURNING id`,
      )
      .bind(id, expiresAt),
  ]);
  if (!stopped.results.length)
    throw new HttpError(409, "回复已生成", "already_completed");
}

function cancelledSend(): never {
  throw new HttpError(499, "已停止生成", "cancelled");
}

async function requirePendingSend(db: DB, requestId: string | null) {
  if (!requestId) return;
  const state = await db
    .prepare(`SELECT state FROM (${FINISHED_SENDS}) WHERE id = ?`)
    .bind(requestId)
    .first<string>("state");
  if (state === "cancelled") cancelledSend();
  if (state === "already_completed")
    throw new HttpError(409, "回复已生成", "already_completed");
}

// If the first reply was saved before the connection broke, resume that topic.
async function completedOpening(db: DB, requestId: string, content: string) {
  const id = await db
    .prepare(
      "SELECT session_id FROM ai_chat_messages WHERE id = ? AND role = 'assistant'",
    )
    .bind(requestId)
    .first<string>("session_id");
  if (!id) return null;
  const { session, messages } = await getAiChatSession(db, id);
  const index = messages.findIndex(({ id }) => id === requestId);
  const opener = messages[index - 2];
  const userMessage = messages[index - 1];
  const assistantMessage = messages[index];
  if (
    session.space !== "mascot" ||
    opener?.role !== "assistant" ||
    opener.model ||
    userMessage?.role !== "user" ||
    userMessage.content !== content ||
    assistantMessage?.id !== requestId
  )
    throw new HttpError(409, "聊天请求已使用", "already_completed");
  return { session, userMessage, assistantMessage };
}

type ChatSource = {
  database: D1Database;
  bucket: R2Bucket;
  openArtifactsOrigin?: string;
  openArtifactsMcpToken?: string;
  openArtifactsPublicOrigin?: string;
  openArtifactsSsoSecret?: string;
  /** Numeric portal user id; the account DO currently serves user 1 only. */
  portalUserId?: number;
} & (
  | {
      sessionToken: string;
      sandbox?: Env["SKILL_SANDBOX"];
      reserveDaily?: (sessionId: string) => void;
      side?: boolean;
      queuedFiles?: Promise<PendingFile[]>;
      background?: boolean;
    }
  | { scheduledTask: string }
);

export async function sendAiChatMessage(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
  source: ChatSource,
  signal?: AbortSignal,
  onDelta?: (text: string) => void,
  onTrace?: (frame: TraceFrame) => void,
): Promise<AiChatSendResponse> {
  const plan = await prepareAiChatMessage(
    db,
    body,
    now,
    source,
    signal,
    onDelta,
    onTrace,
  );
  if (plan.completed) return plan.completed;
  try {
    const operation = await plan.prepare();
    try {
      const result = await runAgent(operation.options);
      return await operation.commit(operation.result(result));
    } finally {
      await operation.close();
    }
  } catch (error) {
    throw await plan.failure(error);
  }
}

// Validate and construct the business input without starting a model request.
// The session plugin owns the lifetime of the prepared request and its commit.
export async function prepareAiChatMessage(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
  source: ChatSource,
  signal?: AbortSignal,
  onDelta?: (text: string) => void,
  onTrace?: (frame: TraceFrame) => void,
) {
  const startedAt = performance.now();
  let firstTextMs: number | undefined;
  const files =
    "queuedFiles" in source && source.queuedFiles
      ? await source.queuedFiles
      : parseAttachments(body.attachments);
  const content =
    files.length && !text(body.content, "").trim()
      ? "请阅读附件并根据其中的请求作答。"
      : boundedText(body.content, 4000, "消息");
  const attachments = files.map(fileInfo);
  const images = files.flatMap((file) =>
    fileKind(file.name) === "image"
      ? (file.images ?? []).map(({ data, mimeType }) => ({
          type: "image" as const,
          data,
          mimeType,
        }))
      : [],
  );
  const prompt = files.length
    ? content + "\n本次附件清单：" + JSON.stringify(attachments)
    : content;
  const requestId = body.requestId === undefined ? null : text(body.requestId);
  if (requestId !== null && !/^[a-f0-9]{32}$/.test(requestId))
    bad("聊天请求 ID 格式不正确");
  const options = chatOptions(body);
  const requestedSpace =
    body.space === undefined ? null : chatSpace(body.space);
  const page = body.page === undefined ? undefined : chatPage(body.page);
  const requestedSession =
    body.sessionId === undefined
      ? null
      : await requireSession(db, text(body.sessionId));
  if (requestedSession?.space === "chat" && body.opening !== undefined)
    bad("已有会话无法添加新的开场");
  if (body.opening !== undefined && requestId) {
    const completed = await completedOpening(db, requestId, content);
    if (completed) return { completed };
  }
  const settings = await loadMascotSettings(db);
  const opening =
    body.opening === undefined || !("sessionToken" in source)
      ? null
      : await resolveOpening(
          db,
          body.opening,
          now,
          settings.personalityOverrides,
          source.sessionToken,
        );
  const space =
    requestedSession?.space ??
    (opening ? "mascot" : (requestedSpace ?? "chat"));
  const dailyId =
    space === "mascot" ? await mascotSessionId(beijingDate(now)) : null;
  // Board openings and mascot chat share today's conversation, even when
  // the caller omitted the session id or supplied yesterday's.
  if (dailyId && "reserveDaily" in source) source.reserveDaily?.(dailyId);
  const current =
    dailyId && dailyId !== requestedSession?.id
      ? await findSession(db, dailyId)
      : requestedSession;
  const defaults =
    current ??
    (!options.providerId && !options.model
      ? featureModel(settings, space)
      : null);
  const providerId = options.providerId || defaults?.providerId || "";
  const model = options.model || defaults?.model || "";
  const identity = await resolveChatRole(
    db,
    settings,
    space,
    options.persona,
    current?.persona,
  );
  const persona = identity.role?.id ?? "";
  const includeContext =
    options.includeContext ??
    (space === "mascot"
      ? !opening || opening.kind === "care"
      : (current?.includeContext ?? true));
  // An opening can suppress automatic lookups without disabling an explicit creation request.
  const allowCreate =
    space === "mascot" ? options.includeContext !== false : includeContext;
  const newChat = !current && space === "chat" && "sessionToken" in source;
  const discussionOnly =
    "side" in source && !!source.side && !includeContext && !files.length;
  const [providers, tools] = await Promise.all([
    loadLlmProviders(db),
    discussionOnly ? [] : listChatTools(db),
  ]);
  const provider = selectLlmProvider(providers, { providerId, model });
  const replyId = requestId ?? randomToken(12);
  const trace =
    space === "chat"
      ? createTrajectory(
          replyId,
          prompt,
          "scheduledTask" in source ? "定时任务" : "用户",
          identity.role?.enabled ? identity.role.instructions : "",
          onTrace,
        )
      : undefined;
  const sandbox =
    space === "chat" && "sessionToken" in source ? source.sandbox : undefined;
  const globalModel = globalTextModel(settings);
  const compression = settings.featureModels?.compaction ?? globalModel;
  const id = dailyId ?? current?.id ?? randomToken(12);
  // A new chat has no session row until commit; the guard still lets the model
  // create Host artifacts during this turn and holds their bindings here.
  const pendingHostArtifacts: HostArtifactBinding[] = [];
  const requestedEffort =
    body.reasoningEffort === undefined &&
    space === "chat" &&
    !current &&
    defaults &&
    !settings.featureModels?.chat
      ? settings.agentReasoningEffort
      : body.reasoningEffort;
  const reasoning = getReasoningOptions(provider.protocol, model);
  const effort = reasoning?.levels.find((level) => level === requestedEffort);
  if (requestedEffort !== undefined && !effort)
    bad("当前模型不支持所选思考强度");
  const chatModel = createChatModel(
    source.database,
    id,
    provider,
    model,
    effort ?? reasoning?.defaultLevel,
    trace,
    Boolean(sandbox),
    compression && { binding: compression, providers },
  );
  await requirePendingSend(db, requestId);
  if (images.length && !chatModel.imageInput)
    bad("当前模型不支持图片，请切换到视觉模型");
  if (chatModel.maxImages && images.length > chatModel.maxImages)
    bad(
      `当前模型每次请求最多支持 ${chatModel.maxImages} 张图片，请减少图片或更换模型`,
    );
  const stamp = now.toISOString();
  const background = "background" in source && source.background;
  const initialTitle = [...content].slice(0, 24).join("");
  let session: AiChatSessionSummary | undefined;
  let createSession: (() => Promise<unknown>) | undefined;
  if (background) {
    if (space !== "chat") bad("只有普通聊天支持后台生成");
    // A queued turn's model belongs to the message. Keep the session selection.
    if (current)
      session = body.queued
        ? current
        : { ...current, persona, providerId, model };
    else {
      // Publish a new conversation only after the Agent and upload are ready.
      session = {
        id,
        title: initialTitle,
        pinned: false,
        persona,
        providerId,
        model,
        includeContext,
        space,
        createdAt: stamp,
        updatedAt: stamp,
      };
      createSession = () =>
        db
          .prepare(
            `INSERT INTO ai_chat_sessions
       (id, title, persona, provider_id, model, include_context, space, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'chat', ?, ?)`,
          )
          .bind(
            id,
            initialTitle,
            persona,
            providerId,
            model,
            Number(includeContext),
            stamp,
            stamp,
          )
          .run();
    }
  }
  let proposal: PlanProposal | undefined;
  let newPlan: Task | undefined;
  const boardTurn: BoardTurn | undefined =
    "sessionToken" in source && includeContext ? {} : undefined;
  const artifacts: Artifact[] = [];
  const spills: Artifact[] = [];
  const includeProductSkill =
    includeContext && "sessionToken" in source && !source.side;
  // The Host MCP token belongs to the portal user, never to the deployment.
  let artifactsMcpToken = source.openArtifactsMcpToken;
  if (
    !artifactsMcpToken &&
    source.openArtifactsOrigin &&
    source.openArtifactsPublicOrigin &&
    source.openArtifactsSsoSecret &&
    source.portalUserId
  ) {
    const profile = await db
      .prepare("SELECT username FROM users WHERE id = ?")
      .bind(source.portalUserId)
      .first<{ username: string }>();
    if (profile) {
      try {
        artifactsMcpToken =
          (await ensureHostMcpToken(
            db,
            {
              OPEN_ARTIFACTS_ORIGIN: source.openArtifactsOrigin,
              OPEN_ARTIFACTS_PUBLIC_ORIGIN: source.openArtifactsPublicOrigin,
              OPEN_ARTIFACTS_SSO_SECRET: source.openArtifactsSsoSecret,
            },
            { id: source.portalUserId, username: profile.username },
            now.toISOString(),
          )) ?? undefined;
      } catch (error) {
        logger.warn({
          event: "open_artifacts.mcp_token_failed",
          userId: source.portalUserId,
          ...errorFields(error),
        });
      }
    }
  }
  const extensions = chatExtensions(db, {
    bucket: source.bucket,
    openArtifactsOrigin: source.openArtifactsOrigin,
    openArtifactsMcpToken: artifactsMcpToken,
    openArtifactsPublicOrigin: source.openArtifactsPublicOrigin,
    discussionOnly,
    includeProductSkill,
    skillExecution: sandbox
      ? { sandbox, artifacts, spills, bucket: source.bucket }
      : undefined,
    boardTurn,
    onCreatePlan:
      "sessionToken" in source && allowCreate
        ? (task) => {
            newPlan = task;
          }
        : undefined,
    onDraft:
      "sessionToken" in source
        ? (draft) => {
            if (proposal && proposal !== draft)
              bad("本轮已有待确认草案，不能重复提交");
            proposal = draft;
          }
        : undefined,
    imageInput: chatModel.imageInput,
    hostArtifacts:
      space === "chat"
        ? {
            sessionId: current?.id ?? id,
            exists: !!current,
            pending: pendingHostArtifacts,
          }
        : undefined,
    ...identity,
    sessionId: current?.id,
    skillLog: { sessionId: current?.id ?? id, requestId: replyId },
    settings,
    space,
    opening,
    tools,
    includeContext,
    files: "sessionToken" in source ? files : undefined,
    now,
  });
  if ("scheduledTask" in source) {
    extensions.push(() => ({
      system: `这条消息由用户设置的定时任务发送。当前北京时间为 ${beijingDate(now)} ${beijingTime(now)}。直接执行本次请求并报告结果，如有未完成的部分请说明原因。`,
    }));
  } else if (includeProductSkill) {
    // Use only the space left after history, tools and existing context.
    extensions.push(() => ({
      context: {
        instruction:
          "以下是本轮提问的页面和时间。能执行的操作以本轮实际提供的工具为准。",
        text: `提问页面：${productPages[page ?? space]}。北京时间：${beijingDate(now)} ${beijingTime(now)}。`,
      },
    }));
  }
  async function prepare(turn?: ChatTurn) {
    const publishText = onDelta
      ? (text: string) => {
          if (firstTextMs === undefined && text.trim())
            firstTextMs = Math.round(performance.now() - startedAt);
          onDelta(text);
        }
      : undefined;
    // Background chat passes a checkpoint callback as onDelta. Only a direct
    // HTTP stream has already delivered its visible deltas to a consumer.
    const retryAfterOutput =
      !publishText || ("sessionToken" in source && source.background === true);
    const prepared = await prepareChatAgent({
      turn,
      model: chatModel,
      prompt,
      images,
      requireAttachmentTools: files.length > images.length,
      signal,
      onDelta: publishText,
      retryAfterOutput,
      extensions,
      history: opening ? [{ role: "assistant", content: opening.text }] : [],
      loadContext: current
        ? async (fixedTokens, filterHistory, overflow) => {
            if (overflow) await requirePendingSend(db, requestId);
            const context = await loadChatContext(
              db,
              current.id,
              chatModel,
              { prompt, images },
              fixedTokens,
              filterHistory,
              signal,
              overflow,
            );
            if (context.checkpoint) await requirePendingSend(db, requestId);
            return context;
          }
        : undefined,
    });
    return {
      ...prepared,
      commit: (answer: ChatAnswer) => commit(answer, turn),
    };
  }

  async function commit(
    { reply, context }: ChatAnswer,
    turn?: ChatTurn,
  ): Promise<AiChatSendResponse> {
    if (signal?.aborted) cancelledSend();
    const titleTool = tools.find(({ name }) => name === "generate_title");
    const generated =
      newChat &&
      titleTool?.mode === "auto" &&
      titleTool.extension?.name === "generate_title"
        ? await generateChatTitle(
            source.database,
            id,
            provider,
            model,
            titleTool.binding ?? globalModel,
            titleTool.extension.prompt,
            content,
            reply.text,
            trace,
            signal,
          )
        : undefined;
    if (signal?.aborted) cancelledSend();
    reply.usage.timing = {
      elapsedMs: Math.round(performance.now() - startedAt),
      firstTextMs,
    };
    if (generated)
      reply.usage.turn = turnUsage([reply.usage.turn, generated.usage]);

    const userMessage: AiChatMessage = {
      id: randomToken(12),
      role: "user",
      content,
      ...(files.length && { attachments }),
      model: "",
      createdAt: stamp,
    };
    const assistantMessage: AiChatMessage = {
      // Inserting the reply last marks this request as completed in the same transaction.
      id: replyId,
      role: "assistant",
      content: reply.text + artifactLinks(replyId, artifacts),
      proposal,
      thinking: replyThinking(trace?.run),
      toolCalls: replyToolCalls(trace?.run),
      usage: reply.usage,
      model,
      createdAt: stamp,
    };
    const firstSentence = content.split(/[\n。！？!?]|\.(?=\s)/, 1)[0].trim();
    const title =
      "scheduledTask" in source
        ? source.scheduledTask
        : [...(generated?.title || opening?.title || firstSentence || content)]
            .slice(0, 24)
            .join("");
    // A retry can reconnect to a turn that started before the user changed
    // settings. Keep later edits and always update provider and model together.
    const initial = current ?? { persona, providerId, model, includeContext };
    const sessionModel = session ?? { providerId, model };
    const saveSession =
      current || background
        ? db
            .prepare(
              `UPDATE ai_chat_sessions SET title = CASE WHEN title = ? THEN COALESCE(?, title) ELSE title END,
        persona = CASE WHEN persona = ? THEN ? ELSE persona END,
        provider_id = CASE WHEN (provider_id, model) = (?, ?) THEN ? ELSE provider_id END,
        model = CASE WHEN (provider_id, model) = (?, ?) THEN ? ELSE model END,
        include_context = CASE WHEN include_context = ? THEN ? ELSE include_context END,
        updated_at = MAX(updated_at, ?)
        WHERE ${SESSION_FILTER} AND ${SEND_PENDING} RETURNING ${SESSION_COLUMNS}`,
            )
            .bind(
              initialTitle,
              background && !current ? title : null,
              initial.persona,
              persona,
              initial.providerId,
              initial.model,
              sessionModel.providerId,
              initial.providerId,
              initial.model,
              sessionModel.model,
              Number(initial.includeContext),
              Number(includeContext),
              stamp,
              id,
              requestId,
            )
        : db
            .prepare(
              `INSERT INTO ai_chat_sessions
        (id, title, persona, provider_id, model, include_context, space, created_at, updated_at)
        SELECT ?, ?, ?, ?, ?, ?, ?, ?, ? WHERE ${SEND_PENDING}
        ON CONFLICT(id) DO UPDATE SET
          persona = excluded.persona, provider_id = excluded.provider_id,
          model = excluded.model, include_context = excluded.include_context,
          updated_at = MAX(ai_chat_sessions.updated_at, excluded.updated_at)
        WHERE excluded.space = 'mascot' AND ai_chat_sessions.space = 'mascot'
        RETURNING ${SESSION_COLUMNS}`,
            )
            .bind(
              id,
              title,
              persona,
              providerId,
              model,
              Number(includeContext),
              space,
              stamp,
              stamp,
              requestId,
            );
    const messages = [userMessage, assistantMessage];
    if (opening)
      messages.unshift({
        id: randomToken(12),
        role: "assistant",
        content: opening.text,
        model: "",
        createdAt: stamp,
      });
    const saveMessages = messages.map((message) =>
      db
        .prepare(
          `INSERT INTO ai_chat_messages (id, session_id, role, content, model, created_at, usage_json,proposal_json)
      SELECT ?, id, ?, ?, ?, ?, ?, ? FROM ai_chat_sessions
      WHERE ${SESSION_FILTER} AND ${SEND_PENDING}`,
        )
        .bind(
          message.id,
          message.role,
          message.content,
          message.model,
          message.createdAt,
          message.usage ? JSON.stringify(message.usage) : null,
          message.proposal ? JSON.stringify(message.proposal) : null,
          id,
          requestId,
        ),
    );
    const writes = [
      saveSession,
      ...pendingHostArtifacts.map((artifact) =>
        hostArtifactBindingStatement(db, id, artifact, stamp),
      ),
    ];
    if (context?.checkpoint) {
      writes.push(
        db
          .prepare(
            `UPDATE ai_chat_sessions SET context_summary = ?, compacted_through = ?
           WHERE ${SESSION_FILTER} AND compacted_through = ? AND ${SEND_PENDING}`,
          )
          .bind(
            context.summary,
            context.checkpoint.through,
            id,
            context.checkpoint.previous,
            requestId,
          ),
      );
    }
    writes.push(
      db
        .prepare(
          `UPDATE ai_chat_messages SET proposal_json=json_set(proposal_json,'$.state','superseded')
         WHERE session_id=? AND proposal_json->>'$.state'='pending' AND ${SEND_PENDING}`,
        )
        .bind(id, requestId),
    );
    writes.push(...saveMessages);
    writes.push(
      ...(await saveAttachments(db, source.bucket, userMessage.id, files)),
    );
    writes.push(
      ...(await saveArtifacts(db, source.bucket, replyId, artifacts)),
    );
    writes.push(...(await saveSpills(db, source.bucket, replyId, spills)));
    if (boardTurn?.tag)
      writes.push(insertTag(db, boardTurn.tag, userMessage.id));
    if (newPlan) writes.push(insertTask(db, newPlan, userMessage.id));
    if (trace) {
      const run = trace.finish("complete");
      // Tool success can mean "already exists". Only persist creation receipts
      // alongside the real INSERTs, never on a failed or cancelled trace.
      const input = run.records.find((record) => record.kind === "user");
      if (input && (newPlan || boardTurn?.tag))
        input.created = { plan: newPlan?.title, tag: boardTurn?.tag?.name };
      writes.push(saveTrajectory(db, id, stamp, run, userMessage.id));
    }
    const [saved] = await db.batch<SessionRow>(writes);
    const row = saved.results[0];
    if (!row) {
      if (opening && requestId) {
        const completed = await completedOpening(db, requestId, content);
        if (completed) return completed;
      }
      await requirePendingSend(db, requestId);
      return missingSession();
    }
    turn?.commitOriginals?.();
    return {
      session: sessionSummary(row),
      userMessage,
      assistantMessage,
      createdPlanId: newPlan?.id,
      createdPlanTagId: boardTurn?.tag?.id,
    };
  }
  async function failure(error: unknown) {
    if (trace && (current || background) && trace.run.records.length) {
      const interrupted =
        signal?.aborted || (error instanceof HttpError && error.status === 499);
      const run = trace.finish(interrupted ? "interrupted" : "failed");
      try {
        await saveTrajectory(db, id, now.toISOString(), run).run();
      } catch (saveError) {
        // A failed snapshot must not replace the original cancellation or error.
        logger.warn({
          event: "chat.trajectory_save_failed",
          sessionId: id,
          requestId,
          ...errorFields(saveError),
        });
      }
    }
    if (signal?.aborted) return new HttpError(499, "已停止生成", "cancelled");
    return error instanceof AgentError
      ? new HttpError(400, error.message, "ai_failed", {
          reason: error.reason,
          cause: error,
        })
      : error;
  }
  return {
    session,
    createSession,
    content,
    prompt,
    files,
    settings,
    providers,
    trace: trace?.run,
    prepare,
    failure,
  };
}

export type ChatPlan = Extract<
  Awaited<ReturnType<typeof prepareAiChatMessage>>,
  { files: PendingFile[] }
>;

// The assistant INSERT has already consumed SEND_PENDING. Check this batch's
// fresh user ID before attaching a successful trace to a reply.
function saveTrajectory(
  db: DB,
  sessionId: string,
  stamp: string,
  run: TraceRun,
  userId?: string,
) {
  return db
    .prepare(
      `INSERT INTO ai_chat_trajectories
    (session_id,run_id,assistant_message_id,started_at,state,records_json)
    SELECT id,?2,?3,?4,?5,?6 FROM ai_chat_sessions
    WHERE id=?1 AND user_id=1 AND space='chat'
      AND (?7 IS NULL OR (
        EXISTS(SELECT 1 FROM ai_chat_messages WHERE id=?7 AND session_id=?1 AND role='user')
        AND EXISTS(SELECT 1 FROM ai_chat_messages WHERE id=?3 AND session_id=?1 AND role='assistant')
      ))
    ON CONFLICT(session_id,run_id) DO UPDATE SET
      assistant_message_id=excluded.assistant_message_id, started_at=excluded.started_at,
      state=excluded.state,records_json=excluded.records_json
    WHERE ai_chat_trajectories.assistant_message_id IS NULL`,
    )
    .bind(
      sessionId,
      run.id,
      userId ? run.id : null,
      stamp,
      run.state,
      JSON.stringify(run.records),
      userId ?? null,
    );
}

export async function getChatTrajectory(
  db: DB,
  sessionId: string,
  before: string | null,
): Promise<TracePage> {
  const session = await requireSession(db, sessionId);
  if (session.space !== "chat") return missingSession();
  const cursor = before?.match(
    /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z)~([01])~([1-9]\d*)$/,
  );
  if (before !== null && (!cursor || !Number.isSafeInteger(Number(cursor[3]))))
    return bad("轨迹游标无效");
  const pageSize = 12;
  const { results } = await db
    .prepare(
      `
    WITH turns AS (
      SELECT m.created_at AS stamp,0 AS failed,m.rowid AS position,m.id AS runId,t.id AS traceId
      FROM ai_chat_messages m LEFT JOIN ai_chat_trajectories t ON t.assistant_message_id=m.id
      WHERE m.session_id=?1 AND m.role='assistant'
      UNION ALL
      SELECT started_at,1,id,run_id,id FROM ai_chat_trajectories
      WHERE session_id=?1 AND assistant_message_id IS NULL
    ), page AS (
      SELECT *, ROW_NUMBER() OVER (ORDER BY stamp,failed,position) AS turn FROM turns ${cursor ? "WHERE (stamp,failed,position) < (?2,?3,?4)" : ""}
      ORDER BY stamp DESC,failed DESC,position DESC LIMIT ${pageSize + 1}
    )
    SELECT page.*,t.state,t.records_json FROM page LEFT JOIN ai_chat_trajectories t ON page.traceId=t.id
    ORDER BY stamp DESC,failed DESC,position DESC`,
    )
    .bind(
      sessionId,
      ...(cursor ? [cursor[1], Number(cursor[2]), Number(cursor[3])] : []),
    )
    .all<{
      stamp: string;
      failed: number;
      position: number;
      turn: number;
      runId: string;
      state: TraceRun["state"] | null;
      records_json: string | null;
    }>();
  const last = results[pageSize - 1];
  return {
    runs: results
      .slice(0, pageSize)
      .reverse()
      .map((row) => ({
        id: row.runId,
        turn: row.turn,
        state: row.state ?? "complete",
        records: row.records_json ? JSON.parse(row.records_json) : [],
      })),
    nextCursor:
      results.length > pageSize
        ? `${last.stamp}~${last.failed}~${last.position}`
        : null,
  };
}
