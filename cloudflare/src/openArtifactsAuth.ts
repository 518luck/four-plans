import { errorFields, logger } from "../../shared/logger";
import { parseOpenArtifactsOrigin } from "../../shared/chatHostArtifacts";
import { sealHostCredential, unsealHostCredential } from "./mcpOAuth";

/**
 * Per-portal-user authentication against the Open Artifacts Host.
 *
 * A portal user is a person signed in to Four Plans; the Host is a separate
 * application with its own users. The Worker maps every portal user to a Host
 * identity through the Host's trusted-header SSO plugin, keeps that user's
 * Host session cookie, and obtains a Host MCP token for that user by approving
 * an internal OAuth client server-side. Nothing is shared between portal
 * users: each gets their own Host user, session, tokens and artifacts.
 */

export interface PortalArtifactsUser {
  id: number;
  username: string;
}

export interface OpenArtifactsAuthEnv {
  OPEN_ARTIFACTS_ORIGIN?: string;
  OPEN_ARTIFACTS_PUBLIC_ORIGIN?: string;
  OPEN_ARTIFACTS_SSO_SECRET?: string;
}

/** The OAuth client the Host pre-registers for the portal's server-side approval. */
export const HOST_OAUTH_CLIENT_ID = "four-plans-portal";
/** The redirect URI registered for it; the Worker reads the code from the redirect, never follows it. */
export const HOST_OAUTH_REDIRECT_PATH = "/api/open-artifacts/oauth-callback";
const SESSION_LABEL = "open-artifacts-host-session";
const TOKEN_LABEL = "open-artifacts-host-mcp";
const MCP_SCOPE = "artifacts.read artifacts.write";

type StoredTokens = {
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
};

function settingsOf(env: OpenArtifactsAuthEnv) {
  const origin = parseOpenArtifactsOrigin(env.OPEN_ARTIFACTS_ORIGIN);
  const publicOrigin = parseOpenArtifactsOrigin(
    env.OPEN_ARTIFACTS_PUBLIC_ORIGIN,
  );
  const secret = env.OPEN_ARTIFACTS_SSO_SECRET?.trim();
  if (!origin || !publicOrigin || !secret || secret.length < 24) return null;
  return { origin, publicOrigin, secret };
}

/** The stable Host identity for one portal user. */
export function hostIdentity(user: PortalArtifactsUser) {
  return {
    subject: `portal-user-${user.id}`,
    email: `user-${user.id}@four-plans.local`,
    name: (user.username || `User ${user.id}`).slice(0, 80),
  };
}

/** Headers the Host's four-plans-sso plugin trusts to sign this portal user in. */
export function hostIdentityHeaders(
  user: PortalArtifactsUser,
  secret: string,
): Headers {
  const identity = hostIdentity(user);
  const headers = new Headers();
  headers.set("x-four-plans-sso", secret);
  headers.set("x-four-plans-user", identity.subject);
  headers.set("x-four-plans-email", identity.email);
  headers.set("x-four-plans-name", encodeURIComponent(identity.name));
  return headers;
}

type AuthRow = {
  session_cookie?: string | null;
  mcp_tokens?: string | null;
};

async function readRow(
  db: Pick<D1Database, "prepare">,
  userId: number,
): Promise<AuthRow | null> {
  return db
    .prepare(
      "SELECT session_cookie, mcp_tokens FROM open_artifacts_users WHERE user_id = ?",
    )
    .bind(userId)
    .first<AuthRow>();
}

async function writeColumn(
  db: Pick<D1Database, "prepare">,
  userId: number,
  column: "session_cookie" | "mcp_tokens",
  value: string | null,
  stamp: string,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO open_artifacts_users (user_id, ${column}, updated_at)
       VALUES (?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET ${column} = excluded.${column}, updated_at = excluded.updated_at`,
    )
    .bind(userId, value, stamp)
    .run();
}

export async function loadHostSession(
  db: Pick<D1Database, "prepare">,
  userId: number,
): Promise<string | null> {
  const row = await readRow(db, userId);
  if (!row?.session_cookie) return null;
  try {
    return await unsealHostCredential(
      db,
      userId,
      SESSION_LABEL,
      row.session_cookie,
    );
  } catch {
    return null;
  }
}

/** Keeps the Host session Cookie the Host just set for this portal user. */
export async function storeHostSession(
  db: Pick<D1Database, "prepare">,
  userId: number,
  setCookies: readonly string[],
  stamp: string,
): Promise<string | null> {
  const cookie = setCookies
    .filter((value) => /^(?:__Host-)?oa_/.test(value))
    .map((value) => value.split(";", 1)[0])
    .join("; ");
  if (!cookie) return null;
  const sealed = await sealHostCredential(db, userId, SESSION_LABEL, cookie);
  await writeColumn(db, userId, "session_cookie", sealed, stamp);
  return cookie;
}

async function readTokens(
  db: Pick<D1Database, "prepare">,
  userId: number,
): Promise<StoredTokens | null> {
  const row = await readRow(db, userId);
  if (!row?.mcp_tokens) return null;
  try {
    const parsed = JSON.parse(
      await unsealHostCredential(db, userId, TOKEN_LABEL, row.mcp_tokens),
    ) as Partial<StoredTokens>;
    if (typeof parsed.accessToken !== "string") return null;
    return {
      accessToken: parsed.accessToken,
      ...(typeof parsed.refreshToken === "string"
        ? { refreshToken: parsed.refreshToken }
        : {}),
      expiresAt: typeof parsed.expiresAt === "number" ? parsed.expiresAt : 0,
    };
  } catch {
    return null;
  }
}

async function writeTokens(
  db: Pick<D1Database, "prepare">,
  userId: number,
  tokens: StoredTokens,
  stamp: string,
): Promise<void> {
  const sealed = await sealHostCredential(
    db,
    userId,
    TOKEN_LABEL,
    JSON.stringify(tokens),
  );
  await writeColumn(db, userId, "mcp_tokens", sealed, stamp);
}

type HostFetchInit = Omit<RequestInit, "headers"> & {
  headers?: HeadersInit;
  cookie?: string | null;
};

/**
 * Calls one Host app-origin path as this portal user: trusted SSO headers prove
 * the identity, and the stored Host session cookie (when there is one) keeps
 * the session stable. Any rolled session cookie is saved for the next call.
 */
async function hostUserFetch(
  db: Pick<D1Database, "prepare">,
  env: OpenArtifactsAuthEnv,
  user: PortalArtifactsUser,
  path: string,
  init: HostFetchInit = {},
  now = new Date().toISOString(),
): Promise<Response | null> {
  const settings = settingsOf(env);
  if (!settings) return null;
  const { origin, publicOrigin, secret } = settings;
  const headers = hostIdentityHeaders(user, secret);
  new Headers(init.headers).forEach((value, key) => headers.set(key, value));
  headers.set("x-forwarded-host", publicOrigin.host);
  headers.set("x-forwarded-proto", publicOrigin.protocol.slice(0, -1));
  headers.delete("host");
  const cookie =
    init.cookie === undefined
      ? await loadHostSession(db, user.id)
      : init.cookie;
  if (cookie) headers.set("cookie", cookie);
  else headers.delete("cookie");
  const response = await fetch(new URL(path, origin), {
    ...init,
    headers,
    redirect: "manual",
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length)
    await storeHostSession(db, user.id, cookies, now).catch((error) => {
      logger.warn({
        event: "open_artifacts.session_store_failed",
        userId: user.id,
        ...errorFields(error),
      });
    });
  return response;
}

async function ensureHostSessionCookie(
  db: Pick<D1Database, "prepare">,
  env: OpenArtifactsAuthEnv,
  user: PortalArtifactsUser,
  now: string,
): Promise<string | null> {
  const existing = await loadHostSession(db, user.id);
  if (existing) return existing;
  const me = await hostUserFetch(
    db,
    env,
    user,
    "/api/open-artifacts.auth.me",
    {},
    now,
  );
  if (!me?.ok) return null;
  return loadHostSession(db, user.id);
}

function base64url(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function randomValue(length = 32) {
  return base64url(crypto.getRandomValues(new Uint8Array(length)));
}

async function tokenRequest(
  origin: URL,
  publicOrigin: URL,
  body: Record<string, string>,
): Promise<{
  accessToken: string;
  refreshToken?: string;
  expiresAt: number;
} | null> {
  const response = await fetch(new URL("/oauth/token", origin), {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "x-forwarded-host": publicOrigin.host,
      "x-forwarded-proto": publicOrigin.protocol.slice(0, -1),
    },
    body: new URLSearchParams(body).toString(),
    redirect: "manual",
  });
  if (!response.ok) return null;
  const tokens = (await response.json().catch(() => null)) as {
    access_token?: unknown;
    refresh_token?: unknown;
    expires_in?: unknown;
  } | null;
  if (typeof tokens?.access_token !== "string") return null;
  const seconds = Number(tokens.expires_in);
  return {
    accessToken: tokens.access_token,
    ...(typeof tokens.refresh_token === "string"
      ? { refreshToken: tokens.refresh_token }
      : {}),
    expiresAt: Date.now() + (Number.isFinite(seconds) ? seconds : 3600) * 1000,
  };
}

/** Approves the portal's OAuth client server-side as this portal user. */
async function authorizeHostMcp(
  db: Pick<D1Database, "prepare">,
  env: OpenArtifactsAuthEnv,
  user: PortalArtifactsUser,
  now: string,
): Promise<StoredTokens | null> {
  const settings = settingsOf(env);
  if (!settings) {
    logger.warn({ event: "open_artifacts.auth_unconfigured", userId: user.id });
    return null;
  }
  const { origin, publicOrigin } = settings;
  const cookie = await ensureHostSessionCookie(db, env, user, now);
  if (!cookie) {
    logger.warn({
      event: "open_artifacts.host_session_missing",
      userId: user.id,
    });
    return null;
  }
  const redirectUri = publicOrigin.origin + HOST_OAUTH_REDIRECT_PATH;
  const resource = publicOrigin.origin + "/mcp";
  const verifier = randomValue();
  const challenge = base64url(
    new Uint8Array(
      await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier)),
    ),
  );
  const state = randomValue(16);
  const approved = await hostUserFetch(
    db,
    env,
    user,
    "/oauth/authorize",
    {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        response_type: "code",
        client_id: HOST_OAUTH_CLIENT_ID,
        redirect_uri: redirectUri,
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        scope: MCP_SCOPE,
        resource,
        decision: "approve",
      }).toString(),
      cookie,
    },
    now,
  );
  if (!approved || approved.status < 300 || approved.status >= 400) {
    logger.warn({
      event: "open_artifacts.authorize_failed",
      userId: user.id,
      status: approved?.status,
      location: approved?.headers.get("location"),
    });
    return null;
  }
  const location = approved.headers.get("location");
  if (!location) return null;
  let code: string | null = null;
  try {
    code = new URL(location).searchParams.get("code");
  } catch {
    return null;
  }
  if (!code) {
    logger.warn({
      event: "open_artifacts.authorize_no_code",
      userId: user.id,
      location,
    });
    return null;
  }
  const tokens = await tokenRequest(origin, publicOrigin, {
    grant_type: "authorization_code",
    code,
    redirect_uri: redirectUri,
    client_id: HOST_OAUTH_CLIENT_ID,
    code_verifier: verifier,
    resource,
  });
  if (!tokens) {
    logger.warn({
      event: "open_artifacts.token_exchange_failed",
      userId: user.id,
    });
    return null;
  }
  await writeTokens(db, user.id, tokens, now);
  return tokens;
}

async function refreshHostMcp(
  db: Pick<D1Database, "prepare">,
  env: OpenArtifactsAuthEnv,
  user: PortalArtifactsUser,
  current: StoredTokens,
  now: string,
): Promise<StoredTokens | null> {
  const settings = settingsOf(env);
  if (!settings || !current.refreshToken) return null;
  const { origin, publicOrigin } = settings;
  const tokens = await tokenRequest(origin, publicOrigin, {
    grant_type: "refresh_token",
    refresh_token: current.refreshToken,
    client_id: HOST_OAUTH_CLIENT_ID,
    resource: publicOrigin.origin + "/mcp",
  });
  if (!tokens) return null;
  const next = {
    ...tokens,
    refreshToken: tokens.refreshToken ?? current.refreshToken,
  };
  await writeTokens(db, user.id, next, now);
  return next;
}

/**
 * Returns a Host MCP access token for this portal user, reusing the stored one,
 * refreshing it, or approving the portal's internal client again.
 */
export async function ensureHostMcpToken(
  db: Pick<D1Database, "prepare">,
  env: OpenArtifactsAuthEnv,
  user: PortalArtifactsUser,
  now = new Date().toISOString(),
): Promise<string | null> {
  if (!settingsOf(env)) return null;
  const current = await readTokens(db, user.id);
  if (current && current.expiresAt > Date.now() + 60_000)
    return current.accessToken;
  if (current?.refreshToken) {
    const refreshed = await refreshHostMcp(db, env, user, current, now).catch(
      (error) => {
        logger.warn({
          event: "open_artifacts.token_refresh_failed",
          userId: user.id,
          ...errorFields(error),
        });
        return null;
      },
    );
    if (refreshed) return refreshed.accessToken;
  }
  try {
    const authorized = await authorizeHostMcp(db, env, user, now);
    return authorized?.accessToken ?? null;
  } catch (error) {
    logger.warn({
      event: "open_artifacts.token_authorize_failed",
      userId: user.id,
      ...errorFields(error),
    });
    return null;
  }
}

/** Persists a Set-Cookie list from a Host response for this user (proxy helper). */
export async function rememberHostCookies(
  db: Pick<D1Database, "prepare">,
  userId: number,
  setCookies: readonly string[],
  now = new Date().toISOString(),
): Promise<string | null> {
  if (!setCookies.some((value) => /^(?:__Host-)?oa_/.test(value))) return null;
  return storeHostSession(db, userId, setCookies, now);
}
