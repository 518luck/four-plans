/// <reference path="./pino-browser.d.ts" />
import pino from "pino/browser.js";
import { redactLogText } from "./logRedaction.ts";

export { redactLogText };

type LoggedError = {
  errorType: string;
  message: string;
  stack?: string;
  location?: string;
  code?: string;
  cause?: LoggedError;
  errors?: LoggedError[];
};

type LogEntry = {
  event: `${string}.${string}`;
  [field: string]:
    string | number | boolean | null | undefined | LoggedError | LoggedError[];
};

// Wrangler 只在本地启动时定义此常量，Vite 只在开发页面提供热更新通道。
declare const FOUR_PLANS_LOCAL_LOG: boolean;
const localWorker =
  typeof FOUR_PLANS_LOCAL_LOG !== "undefined" && FOUR_PLANS_LOCAL_LOG;
const hot = (
  import.meta as ImportMeta & {
    hot?: { send(event: string, data: object): void };
  }
).hot;

export type ClientLogSinkRecord = {
  event?: unknown;
  time?: number;
  level?: number;
  [field: string]: unknown;
};

let clientLogSink: ((record: ClientLogSinkRecord) => void) | undefined;

/** Installed only by the browser build's client log reporter. */
export function setClientLogSink(
  sink: ((record: ClientLogSinkRecord) => void) | undefined,
) {
  clientLogSink = sink;
}

function writeLocalRecord(record: object) {
  let json = JSON.stringify(record);
  // Miniflare 按管道块分别解码，长行可能在汉字中间断开。JSON.parse 会还原原文。
  if (json.length > 16 * 1024) {
    json = json.replace(
      /[\u0080-\uffff]/g,
      (unit) => "\\u" + unit.charCodeAt(0).toString(16).padStart(4, "0"),
    );
  }
  console.log("[four-plans:log]" + json);
}

const inBrowser =
  typeof (globalThis as { window?: unknown }).window !== "undefined";
const transmit =
  hot || inBrowser
    ? {
        send(
          _level: string,
          {
            ts,
            level,
            messages,
          }: {
            ts: number;
            level: { value: number };
            messages: unknown[];
          },
        ) {
          const record = {
            ...(messages[0] as object),
            time: ts,
            level: level.value,
          };
          if (hot) hot.send("four-plans:log", record);
          clientLogSink?.(record);
        },
      }
    : undefined;

export const logger: Record<
  "debug" | "info" | "warn" | "error",
  (entry: LogEntry) => void
> = pino({
  level: "warn",
  browser: {
    asObject: true,
    // 只给本地 Node 进程发送已脱敏的应用日志，避免收集 Wrangler 的其他输出。
    write: localWorker ? writeLocalRecord : undefined,
    transmit,
  },
});

function thrownText(value: unknown) {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return Object.prototype.toString.call(value);
  }
}

// V8 和 Firefox 都可能在堆栈中带上本地目录、账号和查询参数。
// 每一帧保留函数名、脚本名、行列号。
function stackFrames(stack: string) {
  return stack.replace(
    /^(.*?(?:at (?:async )?|@|\())(?:(?:https?|file):\/\/|\/|[a-z]:\\)[^\n]*[\\/]([^\\/\n:?#]+)(?:[?#][^\n]*)?:(\d+):(\d+)(\)?)$/gim,
    "$1$2:$3:$4$5",
  );
}

export function errorFields(error: unknown, secrets: readonly string[] = []) {
  const seen = new Set<Error>();
  const clean = (text: string) => redactLogText(text, secrets);
  function describe(value: unknown): LoggedError {
    if (!(value instanceof Error))
      return { errorType: "unknown", message: clean(thrownText(value)) };
    const message = clean(value.message);
    const fields: LoggedError = { errorType: clean(value.name), message };
    if (
      "code" in value &&
      (typeof value.code === "string" || typeof value.code === "number")
    )
      fields.code = clean(String(value.code));
    if (typeof value.stack === "string") {
      fields.stack = clean(
        stackFrames(value.stack.replace(value.message, () => message)),
      );
      fields.location = fields.stack.match(
        /^(?:\s*at .*?|[^\s@]*@)([\w.-]+\.[cm]?[jt]sx?:\d+:\d+)\)?$/m,
      )?.[1];
    }
    seen.add(value);
    if (value.cause !== undefined && !seen.has(value.cause as Error))
      fields.cause = describe(value.cause);
    if (value instanceof AggregateError)
      fields.errors = value.errors
        .filter((item) => !seen.has(item))
        .map(describe);
    seen.delete(value);
    return fields;
  }

  const fields = describe(error);
  let root = fields;
  while (root.cause) root = root.cause;
  // 业务码留在所属错误层，sourceCode 仅表示运行时或数据库的底层代码。
  const code =
    root.message.match(/:\s*(SQLITE_[A-Z_]+)$/)?.[1] ??
    [root.code, fields.code].find(
      (value) => value && /^(?:E[A-Z]+|(?:ERR|SQLITE)_[A-Z0-9_]+)$/.test(value),
    );
  return {
    ...fields,
    ...(code && { sourceCode: code }),
    ...(root !== fields && {
      causeType: root.errorType,
      causeLocation: root.location,
    }),
  };
}
