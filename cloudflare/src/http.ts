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
  /** Long-lived Host agent token the portal uses internally for its MCP client. */
  OPEN_ARTIFACTS_MCP_TOKEN?: string;
  /** Public portal origin the Host expects as its app origin (for internal MCP calls). */
  OPEN_ARTIFACTS_PUBLIC_ORIGIN?: string;
  /** Host owner key used to create the embedded Host's browser session internally. */
  OPEN_ARTIFACTS_OWNER_KEY?: string;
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
    }),
    ...(upstreamRequestId && {
      upstreamRequestId: redactLogText(upstreamRequestId, sensitive),
    }),
    ...(reason && { reason }),
    ...fields,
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
    ...httpErrorFields(error),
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
