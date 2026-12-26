import log from "loglevel";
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

export const logger: Record<
  "debug" | "info" | "warn" | "error",
  (entry: LogEntry) => void
> = log.getLogger("four-plans");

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
