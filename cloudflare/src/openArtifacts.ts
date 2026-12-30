import { parseOpenArtifactsOrigin } from "../../shared/chatHostArtifacts";
import { currentUser } from "./routes/account";
import { errorFields, logger } from "../../shared/logger";
import type { Env } from "./http";

/**
 * The private Open Artifacts Host sits behind this Worker on the same public
 * origin. `OPEN_ARTIFACTS_ORIGIN` is the Host's internal address; it is not
 * exposed to the browser. Only the Host's app-origin paths are forwarded, so
 * the portal keeps the Host's own sign-in, origin checks, CSP and frame rules.
 */
export function openArtifactsOrigin(
  env: Pick<Env, "OPEN_ARTIFACTS_ORIGIN">,
): URL | null {
  return parseOpenArtifactsOrigin(env.OPEN_ARTIFACTS_ORIGIN);
}

/** Host app-origin paths used by the framed editor and its sign-in flow. */
export function isOpenArtifactsPath(pathname: string): boolean {
  return (
    pathname === "/oauth/authorize" ||
    pathname.startsWith("/a/") ||
    pathname.startsWith("/auth/") ||
    pathname.startsWith("/_open-artifacts/") ||
    pathname.startsWith("/api/open-artifacts.")
  );
}

function forwardedHeaders(request: Request): Headers {
  const url = new URL(request.url);
  const headers = new Headers(request.headers);
  for (const name of [
    "host",
    "authorization",
    "content-length",
    "cf-access-jwt-assertion",
    "x-forwarded-for",
    "forwarded",
    "cf-connecting-ip",
  ])
    headers.delete(name);
  // The Host shares the public origin, but only owns its own cookies.
  const cookies = (headers.get("cookie") ?? "")
    .split(";")
    .map((v) => v.trim())
    .filter((v) => /^(?:__Host-)?oa_/.test(v))
    .join("; ");
  if (cookies) headers.set("cookie", cookies);
  else headers.delete("cookie");
  headers.set("x-forwarded-host", url.host);
  headers.set("x-forwarded-proto", url.protocol.slice(0, -1));
  return headers;
}

/** Calls one Host app-origin path as the browser that made `request`. */
export function fetchOpenArtifacts(
  request: Request,
  env: Pick<Env, "OPEN_ARTIFACTS_ORIGIN">,
  path: string,
  init: RequestInit = {},
): Promise<Response> {
  const origin = openArtifactsOrigin(env);
  if (!origin) throw new Error("Open Artifacts Host is not configured");
  const headers = forwardedHeaders(request);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  return fetch(new URL(path, origin), {
    ...init,
    headers,
    redirect: "manual",
  });
}

/**
 * Same-origin reverse proxy for the Host's app origin. Returns null when this
 * is not a Host path or the Host is not configured, so normal routing applies.
 */
export async function proxyOpenArtifacts(
  request: Request,
  env: Env,
): Promise<Response | null> {
  const url = new URL(request.url);
  if (!isOpenArtifactsPath(url.pathname)) return null;
  const origin = openArtifactsOrigin(env);
  if (!origin) return null;
  const db = env.DB.withSession("first-primary");
  if (
    !(await currentUser(
      db,
      request,
      new Date(env.TEST_NOW || Date.now()).toISOString(),
    ))
  )
    return Response.json(
      { error: "请先登录", code: "unauthorized" },
      { status: 401 },
    );
  const target = new URL(url.pathname + url.search, origin);
  try {
    const response = await fetch(target, {
      method: request.method,
      headers: forwardedHeaders(request),
      redirect: "manual",
      ...(request.method === "GET" || request.method === "HEAD"
        ? {}
        : { body: request.body as BodyInit }),
    });
    const headers = new Headers(response.headers);
    const cookies = headers.getSetCookie();
    headers.delete("set-cookie");
    for (const cookie of cookies)
      if (/^(?:__Host-)?oa_/.test(cookie)) headers.append("set-cookie", cookie);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (error) {
    logger.error({
      event: "open_artifacts.proxy_failed",
      path: url.pathname,
      ...errorFields(error),
    });
    return Response.json(
      {
        error: "作品服务暂时不可用，请稍后重试",
        code: "open_artifacts_unavailable",
      },
      { status: 502 },
    );
  }
}
