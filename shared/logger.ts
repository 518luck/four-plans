import log from "loglevel";

type LogEntry = {
  event: `${string}.${string}`;
  [field: string]: string | number | boolean | null | undefined;
};

export const logger: Record<
  "debug" | "info" | "warn" | "error",
  (entry: LogEntry) => void
> = log.getLogger("four-plans");

// name 和 code 可以来自第三方响应，仅记录已知的运行时标识。
const errorNames = new Set([
  "TypeError",
  "SyntaxError",
  "RangeError",
  "ReferenceError",
  "URIError",
  "AggregateError",
  "AbortError",
  "TimeoutError",
  "NetworkError",
  "SecurityError",
  "QuotaExceededError",
  "InvalidStateError",
  "NotAllowedError",
  "NotSupportedError",
  "DataError",
  "EncodingError",
  "NotReadableError",
  "NotFoundError",
  "DataCloneError",
  "InvalidCharacterError",
]);
const sourceCodes = new Set([
  "ECONNRESET",
  "ECONNREFUSED",
  "ETIMEDOUT",
  "ENOTFOUND",
  "EAI_AGAIN",
  "SQLITE_ERROR",
  "SQLITE_BUSY",
  "SQLITE_LOCKED",
  "SQLITE_READONLY",
  "SQLITE_IOERR",
  "SQLITE_CORRUPT",
  "SQLITE_FULL",
  "SQLITE_TOOBIG",
  "SQLITE_CONSTRAINT",
  "SQLITE_CONSTRAINT_UNIQUE",
  "SQLITE_CONSTRAINT_FOREIGNKEY",
  "SQLITE_CONSTRAINT_NOTNULL",
  "SQLITE_CONSTRAINT_PRIMARYKEY",
  "SQLITE_MISMATCH",
]);

function sourceCode(error: Error) {
  if (
    "code" in error &&
    typeof error.code === "string" &&
    sourceCodes.has(error.code)
  )
    return error.code;
  // D1 常把 SQLite 错误码放在消息末尾，前面可能包含 SQL 和用户数据。
  if (typeof error.message !== "string") return;
  const code = error.message.match(/:\s*(SQLITE_[A-Z_]+)$/)?.[1];
  return code && sourceCodes.has(code) ? code : undefined;
}

function location(error: Error) {
  // V8 的 at ... 和 Firefox 的 function@...，仅保留脚本名和行列号。
  if (typeof error.stack !== "string") return;
  const frame = error.stack.match(
    /^(?:[ \t]+at (?:[^\n]*? \()?|[^\s@]*@)(?:[^?#\n]*\/)?([\w.-]+\.[cm]?[jt]sx?)(?:[?#][^\n]*)?:(\d+):(\d+)\)?$/m,
  );
  if (frame) return `${frame[1]}:${frame[2]}:${frame[3]}`;
}

export function errorFields(error: unknown) {
  if (!(error instanceof Error)) return { errorType: "unknown" };
  let root = error;
  const seen = new Set<Error>();
  while (root.cause instanceof Error && !seen.has(root.cause)) {
    seen.add(root);
    root = root.cause;
  }
  const code = sourceCode(root) ?? sourceCode(error);
  return {
    errorType: errorNames.has(error.name) ? error.name : "Error",
    location: location(error),
    ...(code && { sourceCode: code }),
    ...(root !== error && {
      causeType: errorNames.has(root.name) ? root.name : "Error",
      causeLocation: location(root),
    }),
  };
}
