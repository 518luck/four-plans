import type { Context } from "hono";
import { routePath } from "hono/route";
import { errorFields, logger } from "../../shared/logger";
import { HttpError, bad } from "./domain";

export interface Env {
  SKILL_SANDBOX?: Fetcher;
  CHAT_RUNS: DurableObjectNamespace;
  LOCAL_CHAT_KEEPALIVE?: boolean;
  DB: D1Database;
  ASSETS: Fetcher;
  BROWSER: BrowserRun;
  PUBLIC_ORIGIN: string;
  BOOTSTRAP_TOKEN?: string;
  TEST_NOW?: string;
  QUOTE_URL?: string;
}

export type DB = Pick<D1Database, "prepare" | "batch">;

export type ApiEnv = {
  Bindings: Env;
  Variables: {
    db: DB;
    now: Date;
    stamp: string;
    username: string;
    failureEvent?: `${string}.${string}`;
  };
};

export function requestMediaType(request: Request) {
  return request.headers
    .get("Content-Type")
    ?.split(";", 1)[0]
    .trim()
    .toLowerCase();
}

export function positiveId(value: string, label: string) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id < 1) bad(label + "编号无效");
  return id;
}

export function httpErrorFields(error: unknown) {
  if (!(error instanceof HttpError)) return errorFields(error);
  // 业务层可能把上游 HttpError 再包装成面向用户的错误。
  const source = error.cause instanceof HttpError ? error.cause : error;
  const upstreamStatus = error.upstreamStatus ?? source.upstreamStatus;
  const upstreamCode = error.upstreamCode ?? source.upstreamCode;
  const reason = error.reason ?? source.reason;
  const cause = source.cause;
  return {
    errorCode: error.code,
    ...(source.code !== error.code && { causeCode: source.code }),
    ...(upstreamStatus !== undefined && { upstreamStatus }),
    ...(upstreamCode !== undefined && { upstreamCode }),
    ...(reason && { reason }),
    ...errorFields(cause ?? source),
  };
}

export function apiError(
  error: unknown,
  context:
    | { method: string; route: string }
    | { sessionId: string; requestId: string },
  failureEvent?: ApiEnv["Variables"]["failureEvent"],
): HttpError {
  if (error instanceof HttpError) {
    const cancelled =
      error.status === 499 ||
      error.code === "cancelled" ||
      error.reason === "client_aborted";
    if (
      !cancelled &&
      (error.status >= 500 ||
        error.upstreamStatus !== undefined ||
        error.upstreamCode !== undefined ||
        error.reason ||
        error.cause !== undefined)
    ) {
      logger.error({
        event: failureEvent ?? "api.request_failed",
        ...context,
        status: error.status,
        ...httpErrorFields(error),
      });
    }
    return error;
  }
  logger.error({
    event: failureEvent ?? "api.unexpected_error",
    ...context,
    ...errorFields(error),
  });
  return new HttpError(500, "暂时无法保存，请稍后重试", "internal", {
    cause: error,
  });
}

export function apiErrorResponse(error: unknown, context: Context) {
  const failure = apiError(
    error,
    {
      method: context.req.method,
      route: routePath(context),
    },
    context.var.failureEvent,
  );
  return Response.json(
    { error: failure.message, code: failure.code },
    { status: failure.status },
  );
}
