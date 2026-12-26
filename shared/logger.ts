import log from "loglevel";

type LogEntry = {
  event: `${string}.${string}`;
  [field: string]: string | number | boolean | null | undefined;
};

export const logger: Record<
  "debug" | "info" | "warn" | "error",
  (entry: LogEntry) => void
> = log.getLogger("four-plans");

// 异常消息可能含有用户正文或第三方回执，只取类型与代码位置。
export function errorFields(error: unknown) {
  if (!(error instanceof Error)) return { errorType: "unknown" };
  return {
    errorType: error.name,
    location: error.stack?.match(
      /^\s+at .*?([\w.-]+\.[jt]sx?:\d+:\d+)\)?$/m,
    )?.[1],
  };
}
