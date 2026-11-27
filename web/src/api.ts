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
  QuitAdvice,
  QuitAdviceFavorite,
  QuitAdviceProtocol,
  QuitAdviceSettings,
  QuitWarningItem,
  QuitWarningMode,
  QuitWarningsResponse,
  QuitCoachBaseline,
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
  QuitAdvice,
  QuitAdviceFavorite,
  QuitAdviceProtocol,
  QuitAdviceSettings,
  QuitCoachBaseline,
  QuitCoachRescueResponse,
  QuitCoachState,
  QuitCoachStrategyFeedback,
  QuitEventKind,
  QuitWarningMode,
  QuitWarningsResponse,
  QuitState,
  RecurringHistory,
} from "../../shared/contracts";
export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}
export async function request<T>(
  url: string,
  options: RequestInit = {},
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: "same-origin",
      signal: AbortSignal.timeout(12000),
      ...options,
      headers: { "Content-Type": "application/json", ...options.headers },
    });
  } catch {
    throw new ApiError("暂时连接不上，请检查服务是否启动后重试", 0);
  }
  if (response.status === 204) return undefined as T;
  let body: { error?: string };
  try {
    body = await response.json();
  } catch {
    throw new ApiError("服务返回异常，请稍后重试", response.status);
  }
  if (!response.ok)
    throw new ApiError(body.error || "操作未完成，请稍后重试", response.status);
  return body as T;
}
export const jsonBody = (value: unknown) => JSON.stringify(value);
export function today(): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Shanghai",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value)
    .join("-");
}
export function addDays(date: string, amount: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + amount);
  return value.toISOString().slice(0, 10);
}
export function dateLabel(date: string, weekday = false): string {
  return new Intl.DateTimeFormat("zh-CN", {
    timeZone: "UTC",
    month: "long",
    day: "numeric",
    ...(weekday ? { weekday: "long" as const } : {}),
  }).format(new Date(`${date}T12:00:00Z`));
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

export function getQuitCoachState() {
  return request<QuitCoachState>("/api/quit/coach");
}

export function requestQuitRescue(input: { triggerKey?: string; message?: string }) {
  return request<QuitCoachRescueResponse>("/api/quit/coach/episodes", {
    method: "POST",
    body: jsonBody(input),
  });
}

export function submitCoachEpisodeFeedback(
  episodeId: string,
  input: { generation: string; smoked1h?: boolean; smoked24h?: boolean } &
    (
      | { cravingEased: boolean; strategyFeedback: QuitCoachStrategyFeedback }
      | { cravingEased?: never; strategyFeedback?: never }
    ),
) {
  return request<QuitCoachState>(`/api/quit/coach/episodes/${episodeId}`, {
    method: "PATCH",
    body: jsonBody(input),
  });
}

export function saveQuitCoachBaseline(generation: string, baseline: QuitCoachBaseline) {
  return request<QuitCoachState>("/api/quit/coach/baseline", {
    method: "PUT",
    body: jsonBody({ generation, baseline }),
  });
}

export function clearQuitCoachMemory() {
  return request<QuitCoachState>("/api/quit/coach/memory", { method: "DELETE" });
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

export async function fetchQuitAdvice(
  excludeText = "",
): Promise<QuitAdvice> {
  return request<QuitAdvice>("/api/quit/advice", {
    method: "POST",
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

export async function getAdviceSettings(): Promise<QuitAdviceSettings> {
  return request<QuitAdviceSettings>("/api/settings/advice");
}

export async function saveAdviceSettings(input: {
  enabled: boolean;
  protocol: QuitAdviceProtocol;
  baseUrl: string;
  model: string;
  apiKey?: string;
  clearApiKey?: boolean;
}): Promise<QuitAdviceSettings> {
  return request<QuitAdviceSettings>("/api/settings/advice", {
    method: "PUT",
    body: jsonBody(input),
  });
}

export async function testAdviceSettings(input: {
  protocol?: QuitAdviceProtocol;
  baseUrl?: string;
  model?: string;
  apiKey?: string;
}): Promise<{ status: string; advice: QuitAdvice }> {
  return request<{ status: string; advice: QuitAdvice }>(
    "/api/settings/advice/test",
    {
      method: "POST",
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
  return request<QuitWarningsResponse>(`/api/quit/warnings?${params.toString()}`);
}
