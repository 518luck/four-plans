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

function hasHostCookie(request: Request): boolean {
  return /(?:^|;\s*)(?:__Host-)?oa_/.test(request.headers.get("cookie") ?? "");
}

/**
 * Signs the server itself in as the Host owner for single-user self-hosting.
 * The resulting Host cookies are handed to the browser, so portal users never
 * see a separate Host sign-in. Only use when no valid Host session exists.
 */
export async function signInOpenArtifactsOwner(
  request: Request,
  env: Pick<Env, "OPEN_ARTIFACTS_ORIGIN" | "OPEN_ARTIFACTS_OWNER_KEY">,
): Promise<{ cookie: string; setCookies: string[] } | null> {
  const origin = openArtifactsOrigin(env);
  const key = env.OPEN_ARTIFACTS_OWNER_KEY?.trim();
  if (!origin || !key) return null;
  const headers = forwardedHeaders(request);
  headers.delete("cookie");
  headers.delete("origin");
  headers.delete("sec-fetch-site");
  headers.delete("sec-fetch-mode");
  headers.delete("sec-fetch-dest");
  headers.set("content-type", "application/x-www-form-urlencoded");
  const response = await fetch(new URL("/auth/owner-key", origin), {
    method: "POST",
    headers,
    body: new URLSearchParams({
      key,
      name: "Four Plans",
      return_to: "/",
    }).toString(),
    redirect: "manual",
  });
  if (response.status < 300 || response.status >= 400) return null;
  const setCookies = response.headers
    .getSetCookie()
    .filter((cookie) => /^(?:__Host-)?oa_/.test(cookie));
  const cookie = setCookies.map((value) => value.split(";", 1)[0]).join("; ");
  if (!cookie) return null;
  return { cookie, setCookies };
}

/** A copy of the browser request carrying the server-obtained Host cookies. */
export function withHostCookie(request: Request, cookie: string): Request {
  const headers = new Headers(request.headers);
  headers.set("cookie", cookie);
  return new Request(request, { headers });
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
    const autoLogin =
      !url.pathname.startsWith("/auth/") && !url.pathname.startsWith("/oauth/");
    let hostRequest = request;
    let signInCookies: string[] = [];
    if (autoLogin && env.OPEN_ARTIFACTS_OWNER_KEY && !hasHostCookie(request)) {
      const signedIn = await signInOpenArtifactsOwner(request, env);
      if (signedIn) {
        hostRequest = withHostCookie(request, signedIn.cookie);
        signInCookies = signedIn.setCookies;
      }
    }
    const response = await fetch(target, {
      method: request.method,
      headers: forwardedHeaders(hostRequest),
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
    for (const cookie of signInCookies) headers.append("set-cookie", cookie);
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
