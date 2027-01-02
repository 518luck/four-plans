import { parseOpenArtifactsOrigin } from "../../shared/chatHostArtifacts";
import { currentUserIdentity } from "./routes/account";
import { errorFields, logger } from "../../shared/logger";
import type { Env } from "./http";
import {
  hostIdentityHeaders,
  loadHostSession,
  rememberHostCookies,
} from "./openArtifactsAuth";

/**
 * The private Open Artifacts Host sits behind this Worker on the same public
 * origin. `OPEN_ARTIFACTS_ORIGIN` is the Host's internal address; it is not
 * exposed to the browser. Only the Host's app-origin paths are forwarded, so
 * the portal keeps the Host's origin checks, CSP and frame rules.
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
    "x-four-plans-sso",
    "x-four-plans-user",
    "x-four-plans-email",
    "x-four-plans-name",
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

/** Extra authentication applied to a Host request for one portal user. */
export type HostAuth = {
  headers?: HeadersInit;
  /** `null` removes any Host cookie from the incoming browser request. */
  cookie?: string | null;
};

/** Calls one Host app-origin path as the browser (or portal user) that made `request`. */
export function fetchOpenArtifacts(
  request: Request,
  env: Pick<Env, "OPEN_ARTIFACTS_ORIGIN">,
  path: string,
  init: RequestInit = {},
  auth?: HostAuth,
): Promise<Response> {
  const origin = openArtifactsOrigin(env);
  if (!origin) throw new Error("Open Artifacts Host is not configured");
  const headers = forwardedHeaders(request);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  if (auth) {
    if (auth.cookie) headers.set("cookie", auth.cookie);
    else headers.delete("cookie");
    if (auth.headers)
      new Headers(auth.headers).forEach((value, key) =>
        headers.set(key, value),
      );
  }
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
  let stage = "authenticate";
  try {
    const db = env.DB.withSession("first-primary");
    const now = new Date(env.TEST_NOW || Date.now()).toISOString();
    const user = await currentUserIdentity(db, request, now);
    if (!user)
      return Response.json(
        { error: "请先登录", code: "unauthorized" },
        { status: 401 },
      );
    // With SSO configured the Host never trusts the browser's Host cookie:
    // every request carries this portal user's own session and signed identity.
    stage = "session";
    const sso =
      env.OPEN_ARTIFACTS_PUBLIC_ORIGIN && env.OPEN_ARTIFACTS_SSO_SECRET
        ? {
            headers: hostIdentityHeaders(user, env.OPEN_ARTIFACTS_SSO_SECRET),
            cookie: await loadHostSession(db, user.id),
          }
        : undefined;
    stage = "forward";
    const response = await fetchOpenArtifacts(
      request,
      env,
      url.pathname + url.search,
      {
        method: request.method,
        ...(request.method === "GET" || request.method === "HEAD"
          ? {}
          : { body: request.body as BodyInit }),
      },
      sso,
    );
    const headers = new Headers(response.headers);
    const cookies = headers.getSetCookie();
    headers.delete("set-cookie");
    for (const cookie of cookies)
      if (/^(?:__Host-)?oa_/.test(cookie)) headers.append("set-cookie", cookie);
    if (sso && cookies.length) {
      stage = "save_session";
      await rememberHostCookies(db, user.id, cookies, now);
    }
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  } catch (error) {
    logger.error({
      event: "open_artifacts.proxy_failed",
      path: url.pathname,
      method: request.method,
      stage,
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
