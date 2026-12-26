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

export function apiError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  console.error(
    "API failed",
    error instanceof Error ? error.message : "unknown",
  );
  return new HttpError(500, "暂时无法保存，请稍后重试", "internal");
}

export function apiErrorResponse(error: unknown) {
  const failure = apiError(error);
  return Response.json(
    { error: failure.message, code: failure.code },
    { status: failure.status },
  );
}
