import type { Context } from "hono";
import { routePath } from "hono/route";
import { errorFields, logger, redactLogText } from "../../shared/logger.ts";
import { HttpError, bad } from "./domain.ts";

export interface Env {
  SKILL_SANDBOX?: Fetcher;
  CHAT_RUNS: DurableObjectNamespace;
  LOCAL_CHAT_KEEPALIVE?: boolean;
  DB: D1Database;
  FILES: R2Bucket;
  ASSETS: Fetcher;
  BROWSER: BrowserRun;
  PUBLIC_ORIGIN: string;
  /** Internal origin of the private Open Artifacts Host; unset hides Host creation entries. */
  OPEN_ARTIFACTS_ORIGIN?: string;
  /** Shared secret the portal sends to the Host's four-plans-sso plugin. */
  OPEN_ARTIFACTS_SSO_SECRET?: string;
  /** Public portal origin the Host expects as its app origin (for internal MCP calls). */
  OPEN_ARTIFACTS_PUBLIC_ORIGIN?: string;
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
    failureContext?: {
      taskId?: string;
      requestId?: string;
      stage?: string;
    };
  };
};

/** Internal marker telling scheduled runs the DO already logged this failure. */
export const ERROR_LOGGED_HEADER = "X-Four-Plans-Error-Logged";

export type ApiErrorContext =
  | {
      method: string;
      route: string;
      httpRequestId?: string;
      taskId?: string;
      stage?: string;
      sessionId?: string;
      requestId?: string;
    }
  | {
      sessionId: string;
      requestId: string;
      httpRequestId?: string;
      taskId?: string;
      stage?: string;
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

export function httpErrorFields(
  error: unknown,
  secrets: readonly string[] = [],
) {
  // Keep each wrapper's stack and collect diagnostics even across multiple causes.
  const seen = new Set<Error>();
  const sensitive = [...secrets];
  let errorCode,
    causeCode,
    upstreamStatus,
    upstreamCode,
    upstreamRequestId,
    upstreamBody,
    reason;
  let current = error;
  while (current instanceof Error && !seen.has(current)) {
    seen.add(current);
    if (current instanceof HttpError) {
      errorCode ??= current.code;
      if (current.code !== errorCode) causeCode = current.code;
      upstreamStatus ??= current.upstreamStatus;
      upstreamCode ??= current.upstreamCode;
      upstreamBody ??= current.upstreamBody;
      upstreamRequestId ??= current.upstreamRequestId;
      reason ??= current.reason;
      if (current.secrets) sensitive.push(...current.secrets);
    }
    current = current.cause;
  }
  const fields = errorFields(error, sensitive);
  if (fields.code === errorCode) delete fields.code;
  return {
    ...(errorCode && { errorCode }),
    ...(causeCode && { causeCode }),
    ...(upstreamStatus !== undefined && { upstreamStatus }),
    ...(upstreamCode !== undefined && { upstreamCode }),
    ...(upstreamBody && {
      upstreamBody: redactLogText(upstreamBody, sensitive),
      ...(upstreamBody.includes("\n...[truncated ") && {
        upstreamBodyTruncated: true,
      }),
    }),
    ...(upstreamRequestId && {
      upstreamRequestId: redactLogText(upstreamRequestId, sensitive),
    }),
    ...(reason && { reason }),
    ...fields,
  };
}

function reportError(
  error: unknown,
  context: ApiErrorContext,
  failureEvent?: ApiEnv["Variables"]["failureEvent"],
): { failure: HttpError; logged: boolean } {
  if (error instanceof HttpError) {
    const cancelled =
      error.status === 499 ||
      error.code === "cancelled" ||
      error.reason === "client_aborted";
    const logged =
      !cancelled &&
      (error.status >= 500 ||
        error.upstreamStatus !== undefined ||
        error.upstreamCode !== undefined ||
        error.reason !== undefined ||
        error.cause !== undefined);
    if (logged) {
      logger.error({
        event: failureEvent ?? "api.request_failed",
        ...context,
        status: error.status,
        ...httpErrorFields(error),
      });
    }
    return { failure: error, logged };
  }
  logger.error({
    event: failureEvent ?? "api.unexpected_error",
    ...context,
    ...httpErrorFields(error),
  });
  return {
    failure: new HttpError(500, "暂时无法保存，请稍后重试", "internal", {
      cause: error,
    }),
    logged: true,
  };
}

export function apiError(
  error: unknown,
  context: ApiErrorContext,
  failureEvent?: ApiEnv["Variables"]["failureEvent"],
): HttpError {
  return reportError(error, context, failureEvent).failure;
}

export function apiErrorResponse(error: unknown, context: Context) {
  const httpRequestId = context.get("requestId") as string | undefined;
  const { failure, logged } = reportError(
    error,
    {
      method: context.req.method,
      route: routePath(context),
      ...(httpRequestId && { httpRequestId }),
      ...context.var.failureContext,
    },
    context.var.failureEvent,
  );
  const response = Response.json(
    { error: failure.message, code: failure.code },
    { status: failure.status },
  );
  if (httpRequestId) response.headers.set("X-Request-Id", httpRequestId);
  if (logged) response.headers.set(ERROR_LOGGED_HEADER, "1");
  return response;
}
