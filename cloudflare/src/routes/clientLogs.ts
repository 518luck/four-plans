import { Hono } from "hono";
import { readBoundedJson } from "../auth";
import { bad, HttpError } from "../domain";
import { type ApiEnv, requestMediaType } from "../http";
import { logger, redactLogText } from "../../../shared/logger";
import {
  CLIENT_LOG_EVENT_MAX_LENGTH,
  CLIENT_LOG_EVENT_PATTERN,
  CLIENT_LOG_MAX_BYTES,
} from "../../../shared/clientLogs";

export const CLIENT_LOG_RATE_LIMIT = 60;
export const CLIENT_LOG_RATE_WINDOW_MS = 60_000;

const windows = new Map<string, { startedAt: number; count: number }>();

function allow(username: string, now: number) {
  const current = windows.get(username);
  if (!current || now - current.startedAt >= CLIENT_LOG_RATE_WINDOW_MS) {
    windows.set(username, { startedAt: now, count: 1 });
    return true;
  }
  if (current.count >= CLIENT_LOG_RATE_LIMIT) return false;
  current.count++;
  return true;
}

function objectValue(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function boundedDepth(value: unknown, depth = 0): boolean {
  if (depth > 6) return false;
  if (Array.isArray(value))
    return value.every((item) => boundedDepth(item, depth + 1));
  if (objectValue(value))
    return Object.values(value).every((item) => boundedDepth(item, depth + 1));
  return true;
}

function clientRecord(value: unknown) {
  if (!objectValue(value) || !boundedDepth(value)) bad("提交的数据格式不正确");
  const input = value as Record<string, unknown>;
  const event = input.event;
  if (
    typeof event !== "string" ||
    event.length > CLIENT_LOG_EVENT_MAX_LENGTH ||
    !CLIENT_LOG_EVENT_PATTERN.test(event)
  )
    bad("提交的数据格式不正确");
  const time = input.time;
  if (typeof time !== "number" || !Number.isFinite(time))
    bad("提交的数据格式不正确");
  const level = input.level;
  if (level !== 40 && level !== 50) bad("提交的数据格式不正确");
  const fields: Record<string, unknown> = {};
  for (const [key, field] of Object.entries(input)) {
    if (
      key === "event" ||
      key === "time" ||
      key === "level" ||
      key === "clientTime" ||
      key === "reportRequestId" ||
      key === "__proto__" ||
      key === "constructor" ||
      key === "prototype"
    )
      continue;
    fields[key] = field;
  }
  let redacted: unknown;
  try {
    redacted = JSON.parse(redactLogText(JSON.stringify(fields)));
  } catch {
    bad("提交的数据格式不正确");
  }
  return {
    event,
    time,
    level,
    fields: objectValue(redacted) ? redacted : {},
  };
}

export const clientLogRoutes = new Hono<ApiEnv>();

clientLogRoutes.post("/client-logs", async (c) => {
  if (requestMediaType(c.req.raw) !== "application/json")
    throw new HttpError(415, "请使用 JSON 提交数据");
  if (!allow(c.var.username, c.var.now.getTime()))
    throw new HttpError(429, "日志上报过于频繁，请稍后重试", "rate_limited");
  const value = await readBoundedJson(c.req.raw, CLIENT_LOG_MAX_BYTES);
  const record = clientRecord(value);
  const reportRequestId = c.get("requestId");
  const entry = {
    ...record.fields,
    event: `browser.${record.event}`,
    clientTime: record.time,
    ...(typeof reportRequestId === "string" && { reportRequestId }),
  } as Parameters<typeof logger.warn>[0];
  if (record.level === 50) logger.error(entry);
  else logger.warn(entry);
  return c.body(null, 204);
});
