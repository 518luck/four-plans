import { errorFields, logger } from "../../shared/logger.ts";

const repeatWindowMs = 5_000;
const countWindowMs = 10_000;
const maxEventsPerWindow = 20;
let installed = false;
let countStarted = 0;
let count = 0;
const recent = new Map<string, number>();

export function resetGlobalErrorLogging() {
  recent.clear();
  countStarted = 0;
  count = 0;
}

function allow(event: string, fields: ReturnType<typeof errorFields>): boolean {
  const now = Date.now();
  const key = [
    event,
    fields.errorType,
    fields.message,
    fields.location ?? "",
  ].join("\n");
  const previous = recent.get(key);
  if (previous !== undefined && now - previous < repeatWindowMs) return false;
  recent.set(key, now);
  if (now - countStarted >= countWindowMs) {
    countStarted = now;
    count = 0;
  }
  if (count >= maxEventsPerWindow) return false;
  count++;
  return true;
}

function report(
  event: "ui.uncaught_error" | "ui.unhandled_rejection",
  error: unknown,
) {
  const fields = errorFields(error);
  if (!allow(event, fields)) return;
  logger.error({ event, ...fields });
}

function onError(event: ErrorEvent) {
  report("ui.uncaught_error", event.error ?? event.message);
}

function onUnhandledRejection(event: PromiseRejectionEvent) {
  report("ui.unhandled_rejection", event.reason);
}

/** Catch errors outside React's render tree, such as event handlers and timers. */
export function installGlobalErrorHandlers() {
  if (installed) return;
  installed = true;
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onUnhandledRejection);
}

export function uninstallGlobalErrorHandlers() {
  if (installed) {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onUnhandledRejection);
    installed = false;
  }
  resetGlobalErrorLogging();
}
