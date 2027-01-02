import {
  CLIENT_LOG_ENDPOINT,
  CLIENT_LOG_EVENT_MAX_LENGTH,
  CLIENT_LOG_EVENT_PATTERN,
  CLIENT_LOG_MAX_BYTES,
  type ClientLogLevel,
  type ClientLogRecord,
} from "../../shared/clientLogs.ts";
import {
  redactLogText,
  setClientLogSink,
  type ClientLogSinkRecord,
} from "../../shared/logger.ts";

// Warnings can be frequent, so only a quarter are sent. Errors are rare and
// the most useful for diagnosing a user's failure, so they are kept in full.
const SAMPLE_RATE: Record<ClientLogLevel, number> = { 40: 0.25, 50: 1 };
// Keep a single noisy page from saturating the Worker logs while still
// allowing a burst of independent failures.
const LIMIT_PER_WINDOW: Record<ClientLogLevel, number> = { 40: 12, 50: 30 };
const WINDOW_MS = 60_000;
const encoder = new TextEncoder();

type Window = { startedAt: number; count: number };
let windows: Record<ClientLogLevel, Window> = {
  40: { startedAt: 0, count: 0 },
  50: { startedAt: 0, count: 0 },
};
let installed = false;

function allow(level: ClientLogLevel, now = Date.now()) {
  const current = windows[level];
  if (now - current.startedAt >= WINDOW_MS) {
    current.startedAt = now;
    current.count = 0;
  }
  if (current.count >= LIMIT_PER_WINDOW[level]) return false;
  current.count++;
  return true;
}

function redactedRecord(record: ClientLogRecord) {
  let json: string;
  try {
    json = JSON.stringify(record);
  } catch {
    return undefined;
  }
  if (!json) return undefined;
  try {
    const value = JSON.parse(redactLogText(json));
    if (!value || typeof value !== "object" || Array.isArray(value))
      return undefined;
    return value as ClientLogRecord;
  } catch {
    return undefined;
  }
}

function report(raw: ClientLogRecord) {
  const level = raw.level;
  if (level !== 40 && level !== 50) return;
  if (
    typeof raw.event !== "string" ||
    raw.event.length > CLIENT_LOG_EVENT_MAX_LENGTH ||
    !CLIENT_LOG_EVENT_PATTERN.test(raw.event) ||
    typeof raw.time !== "number" ||
    !Number.isFinite(raw.time)
  )
    return;
  if (Math.random() >= SAMPLE_RATE[level]) return;
  const record = redactedRecord(raw);
  if (!record) return;
  // Redaction must never rewrite the routing fields the Worker validates.
  if (
    record.event !== raw.event ||
    record.time !== raw.time ||
    record.level !== raw.level
  )
    return;
  let body: string;
  try {
    body = JSON.stringify(record);
  } catch {
    return;
  }
  if (encoder.encode(body).byteLength > CLIENT_LOG_MAX_BYTES) return;
  if (!allow(level)) return;
  try {
    const pending = fetch(CLIENT_LOG_ENDPOINT, {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: true,
    });
    // A failed report must never trigger another report.
    void pending.catch(() => {});
  } catch {
    // Reporting failures stay local and silent.
  }
}

/**
 * Registers the browser's Pino warn/error stream as a sampled, redacted
 * reporter. Called by main.tsx only for production builds; development keeps
 * the Vite HMR transport that writes `.logs/browser.log`.
 */
export function installClientLogReporter(): () => void {
  if (installed || typeof window === "undefined") return () => {};
  installed = true;
  windows = {
    40: { startedAt: 0, count: 0 },
    50: { startedAt: 0, count: 0 },
  };
  setClientLogSink((record: ClientLogSinkRecord) => {
    report(record as ClientLogRecord);
  });
  return () => {
    installed = false;
    setClientLogSink(undefined);
  };
}
