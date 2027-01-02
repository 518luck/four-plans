import { errorFields, logger } from "../../shared/logger.ts";
import { upstreamDetails } from "../../shared/upstream.ts";
import { routeTemplate } from "./requestRoute.ts";
import type { ApplyTextModelInput } from "../../shared/modelDefaults.mts";
import type { TraceFrame, TracePage } from "../../shared/trajectory";
export type {
  Bucket,
  Task,
  ActivityDay,
  PlanStatistics,
  Board,
  Session,
  RecurringPlan,
  DailyQuote,
  ReminderSettings,
  DayDetail,
  RecurringDayStatus,
  RecurringRecord,
  RecurringHistory,
  QuitEventKind,
  QuitProfile,
  QuitEvent,
  QuitTriggerStat,
  LlmProviderConfig,
  LlmProviderHeader,
  MascotChatSettings,
  QuitAdvice,
  QuitAdviceFavorite,
  QuitAdviceModelOption,
  QuitAdviceModelsResponse,
  QuitAdviceProtocol,
  QuitAdviceSettings,
  QuitWarningItem,
  QuitWarningMode,
  QuitWarningsResponse,
  QuitCoachEpisode,
  QuitCoachFollowupStats,
  QuitCoachRescueResponse,
  QuitCoachState,
  QuitCoachStrategyFeedback,
  QuitCoachStrategyStat,
  QuitCoachTriageKind,
  QuitCoachWindowStats,
  QuitState,
} from "../../shared/contracts";
import type {
  PlanProposal,
  AiChatRole,
  AiChatRoleInput,
  AiChatSkillPreview,
  AiChatSkillSummary,
  SkillReference,
  SkillPackage,
  SkillPage,
  AiChatTool,
  AiChatToolPatch,
  RuntimePluginPatch,
  RuntimePlugins,
  AiChatSendInput,
  AiChatSendResponse,
  AiChatStreamEvent,
  AiChatSessionDetail,
  AiChatSessionPage,
  AiChatSessionPatch,
  AiChatSessionSummary,
  AiChatSpace,
  MascotConversation,
  GeneratedSmallTalk,
  SmallTalkScene,
  LlmProviderConfig,
  MascotChatSettings,
  QuitAdvice,
  QuitAdviceFavorite,
  QuitAdviceModelsResponse,
  QuitAdviceProtocol,
  QuitAdviceSettings,
  QuitCoachRescueResponse,
  QuitCoachState,
  QuitCoachStrategyFeedback,
  QuitEventKind,
  QuitWarningMode,
  QuitWarningsResponse,
  QuitState,
  RecurringHistory,
  RecurringPlan,
  Task,
} from "../../shared/contracts";
import { AI_CHAT_SANDBOX_TIMEOUT_MS } from "../../shared/contracts.ts";
import { isOpenAiReasoningModel } from "../../shared/llmEndpoint.mts";

const DEFAULT_TIMEOUT_MS = 12_000;
const CHAT_TIMEOUT_MS = 55_000;

// An omitted model can resolve to the user's saved reasoning model on the Worker.
function llmTestTimeout(model?: string, protocol?: QuitAdviceProtocol) {
  const mayUseReasoning =
    protocol !== "anthropic" && (!model || isOpenAiReasoningModel(model));
  return mayUseReasoning ? CHAT_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

export class ApiError extends Error {
  status: number;
  code?: string;
  reason?: string;
  upstream?: ReturnType<typeof upstreamDetails>;
  constructor(
    message: string,
    status: number,
    code?: string,
    options?: ErrorOptions & { reason?: string },
  ) {
    super(message, options);
    this.reason = options?.reason;
    this.status = status;
    this.code = code;
  }
}
export async function request<T>(
  url: string,
  {
    signal,
    timeoutMs = DEFAULT_TIMEOUT_MS,
    deferFailureLog = false,
    ...options
  }: RequestInit & { timeoutMs?: number; deferFailureLog?: boolean } = {},
  readSuccess?: (response: Response) => Promise<T>,
): Promise<T> {
  let response: Response | undefined;
  let failureBody: string | undefined;
  const timeout = AbortSignal.timeout(timeoutMs);
  const httpRequestId = crypto.randomUUID();
  const headers: Record<string, string> =
    options.headers instanceof Headers
      ? Object.fromEntries(options.headers.entries())
      : { ...(options.headers as Record<string, string> | undefined) };
  if (!headers["Content-Type"] && !headers["content-type"])
    headers["Content-Type"] = "application/json";
  for (const key of Object.keys(headers))
    if (key.toLowerCase() === "x-request-id") delete headers[key];
  headers["X-Request-Id"] = httpRequestId;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      ...options,
      signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      headers,
    });
    if (response.status === 204) return undefined as T;
    if (response.ok && readSuccess) return await readSuccess(response);
    if (!response.ok) {
      failureBody = await response.text();
      const body = JSON.parse(failureBody);
      if (typeof body?.error === "string" && body.error)
        throw new ApiError(body.error, response.status, body.code);
      throw new ApiError(
        "操作未完成，请稍后重试",
        response.status,
        body?.code,
        {
          reason: "invalid_error_response",
        },
      );
    }
    return (await response.json()) as T;
  } catch (cause) {
    // 服务端返回的业务错误已在 Worker 处理，浏览器只记录本地失败。
    if (cause instanceof ApiError && !cause.reason) throw cause;
    const status = response?.status ?? 0;
    let reason: string | undefined;
    if (timeout.aborted) reason = "timeout";
    else if (cause instanceof ApiError) reason = cause.reason;
    else if (!response) reason = "network";
    else if (cause instanceof SyntaxError) reason = "invalid_json";
    else reason = "read_failed";
    const secrets = [url, typeof options.body === "string" ? options.body : ""];
    const upstream =
      response && !response.ok
        ? upstreamDetails(response, failureBody, secrets)
        : undefined;
    // 后台聊天在恢复重试结束后统一报告这次操作的结果。
    if (!signal?.aborted && !deferFailureLog) {
      logger.warn({
        event: "client.request_failed",
        method: options.method ?? "GET",
        route: routeTemplate(url),
        httpRequestId,
        module: url.match(
          /^\/api\/(account|assistant|blog|board|chat|diary|export|health-reading|health-records|life-map|login|logout|open-artifacts|quit|quote|recurring|resources|savings|scheduled-tasks|session|settings|setup|statistics|tags|tasks|trash)(?:[/?]|$)/,
        )?.[1],
        status,
        reason,
        ...upstream,
        ...errorFields(cause, secrets),
      });
    }
    if (response?.ok && readSuccess) throw cause;
    const failure =
      cause instanceof ApiError
        ? cause
        : new ApiError(
            response
              ? "服务返回异常，请稍后重试"
              : "暂时连接不上，请检查服务是否启动后重试",
            status,
            undefined,
            { cause, reason },
          );
    if (deferFailureLog) failure.upstream = upstream;
    throw failure;
  }
}
export const jsonBody = (value: unknown) => JSON.stringify(value);

export type ReviewPlan =
  | { source: "task"; plan: Pick<Task, "id" | "version" | "recurringId"> }
  | { source: "recurring"; plan: Pick<RecurringPlan, "id" | "version"> };

function purgeTrashPlan({ source, plan }: ReviewPlan) {
  const resource = source === "task" ? "trash" : "trash/recurring";
  return request<void>(`/api/${resource}/${plan.id}`, {
    method: "DELETE",
    body: jsonBody({ version: plan.version }),
  });
}

export async function purgeSelectedTrash(items: ReviewPlan[]) {
  const recurringIds = new Set(
    items
      .filter(({ source }) => source === "recurring")
      .map(({ plan }) => plan.id),
  );
  // Deleting a recurring plan already removes all its generated tasks.
  const targets = items.filter(
    (item) =>
      item.source === "recurring" ||
      !item.plan.recurringId ||
      !recurringIds.has(item.plan.recurringId),
  );
  return runPlanBatch(
    targets.map(purgeTrashPlan),
    "部分计划未能删除，请检查回收站后重试。",
  );
}

export function moveReviewPlans(items: ReviewPlan[], toShelf: boolean) {
  const requests = items.map(({ source, plan }) => {
    const resource = source === "task" ? "tasks" : "recurring";
    const action = toShelf || source === "recurring" ? "/shelve" : "";
    return request<void>(`/api/${resource}/${plan.id}${action}`, {
      method: toShelf ? "POST" : "DELETE",
      body: jsonBody({ version: plan.version }),
    });
  });
  return runPlanBatch(requests, "部分计划未能移动，请检查列表后重试。");
}

async function runPlanBatch(requests: Promise<void>[], partialFailure: string) {
  const results = await Promise.allSettled(requests);
  const failed = results.filter((result) => result.status === "rejected");
  if (!failed.length) return;
  const unauthorized = failed.find(
    ({ reason }) => reason instanceof ApiError && reason.status === 401,
  );
  if (unauthorized) throw unauthorized.reason;
  if (failed.length === results.length) throw failed[0].reason;
  throw new AggregateError(
    failed.map(({ reason }) => reason),
    partialFailure,
  );
}

export async function getRecurringRecords(
  id: string,
): Promise<RecurringHistory> {
  return request<RecurringHistory>(`/api/recurring/${id}/records`);
}

export async function checkinRecurring(
  id: string,
  date: string,
  done: boolean,
): Promise<RecurringHistory> {
  return request<RecurringHistory>(`/api/recurring/${id}/checkin`, {
    method: "POST",
    body: jsonBody({ date, done }),
  });
}

export async function getQuitState(): Promise<QuitState> {
  return request<QuitState>("/api/quit");
}

export function getQuitCoachState(signal: AbortSignal) {
  return request<QuitCoachState>("/api/quit/coach", { signal });
}

export function requestQuitRescue(input?: {
  replaceEpisodeId: string;
  currentStrategyKey: string;
}) {
  return request<QuitCoachRescueResponse>("/api/quit/coach/episodes", {
    method: "POST",
    timeoutMs: CHAT_TIMEOUT_MS,
    body: jsonBody(input ?? {}),
  });
}

export function updateQuitCoachEpisode(
  episodeId: string,
  input: {
    generation: string;
    triggerKey?: string;
    smoked1h?: boolean;
    smoked24h?: boolean;
  } & (
    | { cravingEased: boolean; strategyFeedback: QuitCoachStrategyFeedback }
    | { cravingEased?: never; strategyFeedback?: never }
  ),
) {
  return request<QuitCoachState>(`/api/quit/coach/episodes/${episodeId}`, {
    method: "PATCH",
    body: jsonBody(input),
  });
}

export async function saveQuitProfile(input: {
  startedAt: string;
  cigarettesPerDay: number;
  pricePerPack: number;
  cigarettesPerPack: number;
}): Promise<QuitState> {
  return request<QuitState>("/api/quit/profile", {
    method: "PUT",
    body: jsonBody(input),
  });
}

export async function createQuitEvent(input: {
  kind: QuitEventKind;
  triggerTag: string;
  notes: string;
  occurredAt?: string;
}): Promise<QuitState> {
  return request<QuitState>("/api/quit/events", {
    method: "POST",
    body: jsonBody(input),
  });
}

export async function deleteQuitEvent(id: string): Promise<QuitState> {
  return request<QuitState>(`/api/quit/events/${id}`, {
    method: "DELETE",
  });
}

export async function resetQuitState(): Promise<QuitState> {
  return request<QuitState>("/api/quit", {
    method: "DELETE",
  });
}

export async function fetchQuitAdvice(excludeText = ""): Promise<QuitAdvice> {
  return request<QuitAdvice>("/api/quit/advice", {
    method: "POST",
    timeoutMs: CHAT_TIMEOUT_MS,
    body: jsonBody(excludeText ? { excludeText } : {}),
  });
}

export async function addQuitAdviceFavorite(input: {
  text: string;
  category?: string;
  source?: "ai" | "builtin" | "custom";
}): Promise<{ favorites: QuitAdviceFavorite[] }> {
  return request<{ favorites: QuitAdviceFavorite[] }>(
    "/api/quit/advice/favorites",
    {
      method: "POST",
      body: jsonBody(input),
    },
  );
}

export async function deleteQuitAdviceFavorite(
  id: string,
): Promise<{ favorites: QuitAdviceFavorite[] }> {
  return request<{ favorites: QuitAdviceFavorite[] }>(
    `/api/quit/advice/favorites/${id}`,
    {
      method: "DELETE",
    },
  );
}

export async function getAdviceSettings(signal: AbortSignal) {
  return request<QuitAdviceSettings>("/api/settings/advice", { signal });
}

export function saveAdviceSettings(input: QuitAdviceSettings) {
  return request<QuitAdviceSettings>("/api/settings/advice", {
    method: "PUT",
    body: jsonBody(input),
  });
}

export function testAdviceSettings(
  input: Partial<Pick<QuitAdviceSettings, "providerId" | "model">>,
) {
  return request<{ status: "ok"; advice: QuitAdvice }>(
    "/api/settings/advice/test",
    {
      method: "POST",
      timeoutMs: llmTestTimeout(input.model),
      body: jsonBody(input),
    },
  );
}

const LLM_PROVIDERS_PATH = "/api/settings/llm-providers";

export function getLlmProviders() {
  return request<{ providers: LlmProviderConfig[] }>(LLM_PROVIDERS_PATH);
}

export function getMascotSettings() {
  return request<MascotChatSettings>("/api/assistant/settings");
}

export function saveMascotSettings(settings: Partial<MascotChatSettings>) {
  return request<MascotChatSettings>("/api/assistant/settings", {
    method: "PUT",
    body: jsonBody(settings),
  });
}

export function applyTextModel(input: ApplyTextModelInput) {
  return request<{
    settings: MascotChatSettings;
    tools: AiChatTool[];
    advice: QuitAdviceSettings;
  }>("/api/assistant/default-models", {
    method: "PUT",
    body: jsonBody(input),
  });
}

export function generateMascotSmallTalk(
  input: {
    scene: SmallTalkScene;
    recent?: string[];
  },
  signal: AbortSignal,
) {
  return request<GeneratedSmallTalk | null>("/api/assistant/small-talk", {
    method: "POST",
    body: jsonBody(input),
    signal,
  });
}

const AI_CHAT_SESSIONS_PATH = "/api/chat/sessions";
const AI_CHAT_ROLES_PATH = "/api/chat/roles";
const AI_CHAT_SKILLS_PATH = "/api/chat/skills";
const AI_CHAT_TOOLS_PATH = "/api/chat/tools";
const CHAT_RUNTIME_PLUGINS_PATH = "/api/chat/runtime-plugins";

export function listRuntimePlugins(signal: AbortSignal) {
  return request<RuntimePlugins>(CHAT_RUNTIME_PLUGINS_PATH, { signal });
}

export function updateRuntimePlugin(patch: RuntimePluginPatch) {
  return request<RuntimePlugins>(CHAT_RUNTIME_PLUGINS_PATH, {
    method: "PATCH",
    body: jsonBody(patch),
  });
}

export async function listChatTools(signal: AbortSignal) {
  const { tools } = await request<{ tools: AiChatTool[] }>(AI_CHAT_TOOLS_PATH, {
    signal,
  });
  return tools;
}

export async function updateChatTool(patch: AiChatToolPatch) {
  const { tools } = await request<{ tools: AiChatTool[] }>(AI_CHAT_TOOLS_PATH, {
    method: "PATCH",
    body: jsonBody(patch),
  });
  return tools;
}

export function listAiChatRoles(signal?: AbortSignal) {
  return request<{ roles: AiChatRole[] }>(AI_CHAT_ROLES_PATH, { signal });
}

export function saveAiChatRole(role: AiChatRoleInput, id?: string) {
  return request<AiChatRole>(
    id ? `${AI_CHAT_ROLES_PATH}/${encodeURIComponent(id)}` : AI_CHAT_ROLES_PATH,
    {
      method: id ? "PUT" : "POST",
      body: jsonBody(role),
    },
  );
}

export function setAiChatRoleEnabled(id: string, enabled: boolean) {
  return request<AiChatRole>(
    `${AI_CHAT_ROLES_PATH}/${encodeURIComponent(id)}`,
    {
      method: "PATCH",
      body: jsonBody({ enabled }),
    },
  );
}

export async function listAiChatSkills(signal: AbortSignal) {
  const { skills } = await request<{ skills: AiChatSkillSummary[] }>(
    AI_CHAT_SKILLS_PATH,
    { signal },
  );
  return skills;
}

export function discoverSkills(
  params: Record<string, string>,
  signal: AbortSignal,
) {
  return request<SkillPage>(
    `${AI_CHAT_SKILLS_PATH}/discover?${new URLSearchParams(params)}`,
    { signal },
  );
}

export type SkillPreviewTarget =
  SkillReference | { source: "local"; file: File };

export function skillPackageUrl(name: string) {
  return `${AI_CHAT_SKILLS_PATH}/package?${new URLSearchParams({ name })}`;
}

export function loadSkillPackage(name: string, signal: AbortSignal) {
  return request<AiChatSkillPreview>(skillPackageUrl(name), { signal });
}

export function loadBuiltinSkillPackage(name: string, signal: AbortSignal) {
  return request<SkillPackage>(
    `${AI_CHAT_SKILLS_PATH}/builtin?${new URLSearchParams({ name })}`,
    { signal },
  );
}

export function previewSkill(target: SkillPreviewTarget, signal: AbortSignal) {
  if (target.source === "local") {
    const zip = /\.zip$/i.test(target.file.name);
    return request<AiChatSkillPreview>(`${AI_CHAT_SKILLS_PATH}/preview`, {
      signal,
      method: "POST",
      body: target.file,
      headers: { "Content-Type": zip ? "application/zip" : "text/markdown" },
    });
  }
  return request<AiChatSkillPreview>(
    `${AI_CHAT_SKILLS_PATH}/preview?${new URLSearchParams(target)}`,
    { signal, timeoutMs: 40_000 },
  );
}

export function setAiChatSkillEnabled(name: string, enabled: boolean) {
  return request<AiChatSkillSummary>(AI_CHAT_SKILLS_PATH, {
    method: "PATCH",
    body: jsonBody({ name, enabled }),
  });
}

export function importAiChatSkill(
  { markdown, files }: SkillPackage,
  originalName?: string | null,
) {
  return request<AiChatSkillSummary>(AI_CHAT_SKILLS_PATH, {
    method: "PUT",
    body: jsonBody({ markdown, files, originalName }),
    timeoutMs: 30_000,
  });
}

export function listAiChatSessions(
  space: AiChatSpace,
  cursor?: string,
  query?: string,
) {
  const params = new URLSearchParams({ space });
  if (cursor) params.set("cursor", cursor);
  const term = query?.trim();
  if (term) params.set("q", term);
  return request<AiChatSessionPage>(AI_CHAT_SESSIONS_PATH + "?" + params);
}

export function getAiChatSession(id: string) {
  return request<AiChatSessionDetail>(
    `${AI_CHAT_SESSIONS_PATH}/${encodeURIComponent(id)}`,
  );
}

export function decidePlanProposal(id: string, decision: "apply" | "cancel") {
  return request<PlanProposal>(
    `/api/assistant/proposals/${encodeURIComponent(id)}`,
    { method: "POST", body: jsonBody({ decision }) },
  );
}

export function getMascotConversation(signal: AbortSignal) {
  return request<MascotConversation>("/api/assistant/conversation", { signal });
}

export function updateAiChatSession(id: string, patch: AiChatSessionPatch) {
  return request<AiChatSessionSummary>(
    `${AI_CHAT_SESSIONS_PATH}/${encodeURIComponent(id)}`,
    { method: "PATCH", body: jsonBody(patch) },
  );
}

export function deleteAiChatSession(id: string) {
  return request<void>(`${AI_CHAT_SESSIONS_PATH}/${encodeURIComponent(id)}`, {
    method: "DELETE",
  });
}

export function getChatTrajectory(
  id: string,
  before: string | null,
  signal: AbortSignal,
) {
  const query = before ? "?before=" + encodeURIComponent(before) : "";
  return request<TracePage>(
    AI_CHAT_SESSIONS_PATH +
      "/" +
      encodeURIComponent(id) +
      "/trajectory" +
      query,
    { signal },
  );
}

export async function* readChatEvents<T>(
  response: Response,
): AsyncGenerator<T> {
  const reader = response.body
    ?.pipeThrough(new TextDecoderStream())
    .getReader();
  if (!reader)
    throw new ApiError("没有收到回复，请重试", 502, undefined, {
      reason: "missing_body",
    });
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      const lines = (buffer + (value ?? "")).split("\n");
      buffer = done ? "" : lines.pop()!;
      for (const line of lines) {
        if (!line.trim()) continue;
        yield JSON.parse(line);
      }
      if (done)
        throw new ApiError("回复传输中断，请重试", 502, undefined, {
          reason: "stream_interrupted",
        });
    }
  } catch (cause) {
    if (cause instanceof ApiError) throw cause;
    throw new ApiError("回复传输中断，请重试", 502, undefined, {
      reason:
        cause instanceof SyntaxError ? "invalid_frame" : "stream_read_failed",
      cause,
    });
  } finally {
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

async function readChatStream(
  response: Response,
  onDelta: (text: string) => void,
  onTrace?: (frame: TraceFrame) => void,
) {
  for await (const event of readChatEvents<AiChatStreamEvent>(response)) {
    switch (event.type) {
      case "trajectory":
        onTrace?.(event);
        break;
      case "delta":
        onDelta(event.text);
        break;
      case "done":
        return event.result;
      case "error":
        throw new ApiError(event.error, event.status, event.code);
    }
  }
  throw new ApiError("回复传输中断，请重试", 502);
}

export function sendAiChatMessage(
  input: AiChatSendInput,
  signal: AbortSignal,
  onDelta?: (text: string) => void,
  onTrace?: (frame: TraceFrame) => void,
) {
  return request<AiChatSendResponse>(
    "/api/chat/send",
    {
      method: "POST",
      headers: onDelta
        ? {
            Accept: onTrace
              ? "application/x-ndjson; trajectory=1"
              : "application/x-ndjson",
          }
        : undefined,
      body: jsonBody(input),
      signal,
      // Allow the Worker to finish the agent loop, title and message save.
      timeoutMs:
        input.space === "mascot"
          ? CHAT_TIMEOUT_MS
          : AI_CHAT_SANDBOX_TIMEOUT_MS + 10_000,
    },
    onDelta
      ? (response) => readChatStream(response, onDelta, onTrace)
      : undefined,
  );
}

export async function cancelAiChatSend(requestId: string) {
  try {
    await request<void>(`/api/chat/send/${encodeURIComponent(requestId)}`, {
      method: "DELETE",
    });
    return "cancelled";
  } catch (cause) {
    if (cause instanceof ApiError && cause.status === 409) return "completed";
    throw cause;
  }
}

export function saveLlmProvider(
  input: Omit<LlmProviderConfig, "id" | "hasApiKey" | "apiKeyMasked"> & {
    id?: string;
    apiKey?: string;
    clearApiKey?: boolean;
  },
) {
  return request<{
    provider: LlmProviderConfig;
    providers: LlmProviderConfig[];
  }>(LLM_PROVIDERS_PATH, {
    method: "PUT",
    body: jsonBody(input),
  });
}

export function deleteLlmProvider(id: string) {
  return request<{ providers: LlmProviderConfig[] }>(
    `${LLM_PROVIDERS_PATH}/${encodeURIComponent(id)}`,
    {
      method: "DELETE",
    },
  );
}

type LlmConnectionInput = {
  providerId?: string;
  protocol: QuitAdviceProtocol;
  baseUrl: string;
  apiKey?: string;
  headers?: LlmProviderConfig["headers"];
};

export function fetchLlmModels(input: LlmConnectionInput) {
  return request<QuitAdviceModelsResponse>(`${LLM_PROVIDERS_PATH}/models`, {
    method: "POST",
    body: jsonBody(input),
  });
}

export function testLlmProvider(
  input: LlmConnectionInput & {
    model: string;
    extraBody?: LlmProviderConfig["extraBody"];
  },
) {
  return request<{ status: "ok"; reply: string }>(
    `${LLM_PROVIDERS_PATH}/test`,
    {
      method: "POST",
      timeoutMs: llmTestTimeout(input.model, input.protocol),
      body: jsonBody(input),
    },
  );
}

export async function getQuitWarnings(
  limit = 4,
  excludeIds: string[] = [],
  mode: QuitWarningMode = "warning",
): Promise<QuitWarningsResponse> {
  const params = new URLSearchParams({
    limit: String(limit),
    mode,
  });
  if (excludeIds.length > 0) {
    params.set("exclude", excludeIds.join(","));
  }
  return request<QuitWarningsResponse>(
    `/api/quit/warnings?${params.toString()}`,
  );
}
