import { parseOpenArtifactsOrigin } from "../../shared/chatHostArtifacts";
import {
  auth,
  extractWWWAuthenticateParams,
  type AuthProvider,
  type FetchLike,
  type OAuthClientMetadata,
  type OAuthClientProvider,
  type OAuthDiscoveryState,
  type StoredOAuthClientInformation,
  type StoredOAuthTokens,
} from "@modelcontextprotocol/client";
import { errorFields, logger, redactLogText } from "../../shared/logger";
import type {
  McpConfig,
  McpOAuthServerStatus,
} from "../../shared/mcpConfig.mjs";
import { hash, randomToken } from "./auth";
import { HttpError } from "./domain";

/**
 * OAuth 2.1 PKCE for the configured Open Artifacts Host.
 *
 * The portal owns the callback and stores per-user credentials in D1. The Host
 * stays the authorization server and MCP resource server; the SDK performs
 * discovery, dynamic client registration, PKCE, token exchange and refresh.
 * Static headers are not used in this mode. Only the trusted Host MCP origin
 * (the portal origin, or OPEN_ARTIFACTS_ORIGIN) is accepted, and token
 * requests are rewritten to the internal Host origin with the public Host
 * headers the reverse proxy uses.
 */

export const MCP_OAUTH_SCOPE = "artifacts.read artifacts.write";
export const MCP_OAUTH_CALLBACK_PATH = "/api/settings/mcp/oauth/callback";
export const MCP_OAUTH_STATE_TTL_MS = 10 * 60 * 1000;

export interface McpOAuthEnv {
  OPEN_ARTIFACTS_ORIGIN?: string;
}

export interface McpOAuthContext {
  db: Pick<D1Database, "prepare">;
  userId?: number;
  openArtifactsOrigin?: string;
  /** Trusted local Host mapping for static-token MCP servers. */
  artifactsHost?: { publicOrigin: string; internalOrigin: string };
}

export class McpOAuthError extends Error {
  readonly code: string;
  readonly status: number;
  readonly secrets?: readonly string[];
  constructor(
    code: string,
    message: string,
    status = 400,
    options?: ErrorOptions & { secrets?: readonly string[] },
  ) {
    super(message, options);
    this.name = "McpOAuthError";
    this.code = code;
    this.status = status;
    this.secrets = options?.secrets;
  }
}

export class McpOAuthRequired extends McpOAuthError {
  constructor(message = "需要先授权 Open Artifacts。") {
    super("mcp_oauth_required", message, 401);
  }
}

export class McpOAuthReauthRequired extends McpOAuthError {
  constructor(message = "Open Artifacts 授权已失效，请重新授权。") {
    super("mcp_oauth_reauth_required", message, 401);
  }
}

export interface TrustedHost {
  publicOrigin: string;
  internalOrigin: string;
  publicMcpUrl: string;
  internalMcpUrl: string;
}

/** HTTPS, or plain HTTP only for a loopback portal (local development). */
export function allowedPublicOrigin(value: unknown): string | null {
  if (typeof value !== "string") return null;
  try {
    const url = new URL(value);
    if (
      url.username ||
      url.password ||
      url.pathname !== "/" ||
      url.search ||
      url.hash
    )
      return null;
    if (url.protocol === "https:") return url.origin;
    if (url.protocol !== "http:") return null;
    const host = url.hostname;
    return host === "localhost" ||
      host === "127.0.0.1" ||
      host === "::1" ||
      host === "[::1]"
      ? url.origin
      : null;
  } catch {
    return null;
  }
}

function mcpUrl(origin: string): string {
  return `${origin}/mcp`;
}

function parseMcpEndpoint(value: string): URL | null {
  try {
    const url = new URL(value);
    if (
      (url.protocol !== "http:" && url.protocol !== "https:") ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      url.pathname !== "/mcp"
    )
      return null;
    return url;
  } catch {
    return null;
  }
}

/** The trusted Host binding for an OAuth server seen in a browser request. */
export function trustedHostForRequest(
  server: { url: string; auth?: unknown },
  requestOrigin: string,
  env: McpOAuthEnv,
): TrustedHost | null {
  if (server.auth !== "oauth") return null;
  const publicOrigin = allowedPublicOrigin(requestOrigin);
  const internal = parseOpenArtifactsOrigin(env.OPEN_ARTIFACTS_ORIGIN);
  const endpoint = parseMcpEndpoint(server.url);
  if (!publicOrigin || !internal || !endpoint) return null;
  if (endpoint.origin !== publicOrigin && endpoint.origin !== internal.origin)
    return null;
  return {
    publicOrigin,
    internalOrigin: internal.origin,
    publicMcpUrl: mcpUrl(publicOrigin),
    internalMcpUrl: mcpUrl(internal.origin),
  };
}

/** The trusted Host binding stored when authorization began. */
export function trustedHostForStored(
  server: { url: string; auth?: unknown },
  publicOrigin: string,
  internalOrigin: string,
): TrustedHost | null {
  if (server.auth !== "oauth") return null;
  const pub = allowedPublicOrigin(publicOrigin);
  const internal = parseOpenArtifactsOrigin(internalOrigin);
  const endpoint = parseMcpEndpoint(server.url);
  if (!pub || !internal || !endpoint) return null;
  if (endpoint.origin !== pub && endpoint.origin !== internal.origin)
    return null;
  return {
    publicOrigin: pub,
    internalOrigin: internal.origin,
    publicMcpUrl: mcpUrl(pub),
    internalMcpUrl: mcpUrl(internal.origin),
  };
}

function allowedHostPath(pathname: string): boolean {
  return (
    pathname === "/mcp" ||
    pathname.startsWith("/.well-known/oauth-") ||
    pathname === "/.well-known/openid-configuration" ||
    pathname.startsWith("/oauth/")
  );
}

/** Server-side fetch for the trusted Host: public origin -> internal origin. */
export function createHostFetch(
  host: Pick<TrustedHost, "publicOrigin" | "internalOrigin">,
  signal?: AbortSignal,
): FetchLike {
  const publicUrl = new URL(host.publicOrigin);
  return async (input, init) => {
    const raw = typeof input === "string" ? input : input.href;
    const url = new URL(raw);
    if (!allowedHostPath(url.pathname))
      throw new McpOAuthError(
        "mcp_oauth_invalid_endpoint",
        "OAuth 请求的地址不在可信 Host 允许的范围内。",
        502,
      );
    let target: URL;
    if (url.origin === host.publicOrigin)
      target = new URL(url.pathname + url.search, host.internalOrigin);
    else if (url.origin === host.internalOrigin) target = url;
    else
      throw new McpOAuthError(
        "mcp_oauth_untrusted_origin",
        "OAuth 请求指向了非当前可信 Host 的地址。",
        502,
      );
    const headers = new Headers();
    new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
    headers.set("x-forwarded-host", publicUrl.host);
    headers.set("x-forwarded-proto", publicUrl.protocol.slice(0, -1));
    headers.delete("host");
    const timeout = AbortSignal.timeout(10_000);
    return fetch(target, {
      method: init?.method ?? "GET",
      headers,
      body: init?.body,
      redirect: "manual",
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    });
  };
}

// ---- Encrypted D1 storage -------------------------------------------------

interface CredentialRow {
  user_id: number;
  server_name: string;
  issuer: string;
  public_origin: string;
  internal_origin: string;
  resource: string;
  client_json: string;
  discovery_json: string;
  tokens_enc: string;
  needs_reauth: number;
  created_at: string;
  updated_at: string;
}

interface StateRow {
  state_hash: string;
  user_id: number;
  server_name: string;
  public_origin: string;
  internal_origin: string;
  return_to: string;
  code_verifier_enc: string;
  discovery_json: string;
  client_json: string;
  expires_at: string;
  created_at: string;
}

const encoder = new TextEncoder();

function bytesToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

function base64UrlToBytes(value: string): Uint8Array {
  const padded =
    value.replace(/-/g, "+").replace(/_/g, "/") +
    "=".repeat((4 - (value.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function vaultKey(
  db: Pick<D1Database, "prepare">,
  userId: number,
): Promise<CryptoKey> {
  const row = await db
    .prepare("SELECT password_hash FROM users WHERE id=?")
    .bind(userId)
    .first<{ password_hash: string }>();
  if (!row?.password_hash)
    throw new McpOAuthError(
      "mcp_oauth_no_user",
      "当前账号暂时无法保存 OAuth 授权。",
      401,
    );
  // Existing login key material: derives an AES-GCM key without adding a new
  // secret. Changing the password invalidates decryption and asks to reauthorize.
  const base = await crypto.subtle.importKey(
    "raw",
    encoder.encode(row.password_hash),
    "HKDF",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: encoder.encode("four-plans:mcp-oauth:v1"),
      info: encoder.encode(`user:${userId}`),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

function additionalData(userId: number, serverName: string): Uint8Array {
  return encoder.encode(`mcp-oauth:${userId}:${serverName}`);
}

async function seal(
  db: Pick<D1Database, "prepare">,
  userId: number,
  serverName: string,
  plain: string,
): Promise<string> {
  const key = await vaultKey(db, userId);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: additionalData(userId, serverName),
    },
    key,
    encoder.encode(plain),
  );
  return `v1.${bytesToBase64Url(iv)}.${bytesToBase64Url(new Uint8Array(cipher))}`;
}

async function unseal(
  db: Pick<D1Database, "prepare">,
  userId: number,
  serverName: string,
  sealed: string,
): Promise<string> {
  const [version, ivText, cipherText] = sealed.split(".");
  if (version !== "v1" || !ivText || !cipherText)
    throw new McpOAuthError(
      "mcp_oauth_unreadable",
      "Open Artifacts 授权数据无法读取，请重新授权。",
      401,
    );
  try {
    const key = await vaultKey(db, userId);
    const plain = await crypto.subtle.decrypt(
      {
        name: "AES-GCM",
        iv: base64UrlToBytes(ivText),
        additionalData: additionalData(userId, serverName),
      },
      key,
      base64UrlToBytes(cipherText),
    );
    return new TextDecoder().decode(plain);
  } catch (cause) {
    throw new McpOAuthError(
      "mcp_oauth_unreadable",
      "Open Artifacts 授权数据无法读取，请重新授权。",
      401,
      { cause },
    );
  }
}

/** Seals a Host credential for one portal user (same vault key as MCP OAuth). */
export function sealHostCredential(
  db: Pick<D1Database, "prepare">,
  userId: number,
  label: string,
  plain: string,
): Promise<string> {
  return seal(db, userId, label, plain);
}

/** Opens a Host credential sealed with {@link sealHostCredential}. */
export function unsealHostCredential(
  db: Pick<D1Database, "prepare">,
  userId: number,
  label: string,
  sealed: string,
): Promise<string> {
  return unseal(db, userId, label, sealed);
}

export async function resolveUserId(
  db: Pick<D1Database, "prepare">,
  username: string | undefined,
): Promise<number> {
  if (!username) throw new HttpError(401, "请先登录", "unauthorized");
  const row = await db
    .prepare("SELECT id FROM users WHERE username=?")
    .bind(username)
    .first<{ id: number }>();
  if (!row) throw new HttpError(401, "请先登录", "unauthorized");
  return row.id;
}

async function loadCredential(
  db: Pick<D1Database, "prepare">,
  userId: number,
  serverName: string,
): Promise<CredentialRow | null> {
  return db
    .prepare(
      "SELECT * FROM mcp_oauth_credentials WHERE user_id=? AND server_name=?",
    )
    .bind(userId, serverName)
    .first<CredentialRow>();
}

async function upsertCredential(
  db: Pick<D1Database, "prepare">,
  row: CredentialRow,
): Promise<void> {
  await db
    .prepare(
      `INSERT INTO mcp_oauth_credentials
         (user_id, server_name, issuer, public_origin, internal_origin, resource,
          client_json, discovery_json, tokens_enc, needs_reauth, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(user_id, server_name) DO UPDATE SET
         issuer=excluded.issuer,
         public_origin=excluded.public_origin,
         internal_origin=excluded.internal_origin,
         resource=excluded.resource,
         client_json=excluded.client_json,
         discovery_json=excluded.discovery_json,
         tokens_enc=excluded.tokens_enc,
         needs_reauth=excluded.needs_reauth,
         updated_at=excluded.updated_at`,
    )
    .bind(
      row.user_id,
      row.server_name,
      row.issuer,
      row.public_origin,
      row.internal_origin,
      row.resource,
      row.client_json,
      row.discovery_json,
      row.tokens_enc,
      row.needs_reauth,
      row.created_at,
      row.updated_at,
    )
    .run();
}

async function loadState(
  db: Pick<D1Database, "prepare">,
  stateHash: string,
): Promise<StateRow | null> {
  return db
    .prepare("SELECT * FROM mcp_oauth_states WHERE state_hash=?")
    .bind(stateHash)
    .first<StateRow>();
}

async function updateState(
  db: Pick<D1Database, "prepare">,
  stateHash: string,
  fields: Partial<
    Pick<StateRow, "code_verifier_enc" | "discovery_json" | "client_json">
  >,
): Promise<void> {
  const row = await loadState(db, stateHash);
  if (!row) throw new Error("OAuth state is missing");
  const next = { ...row, ...fields };
  await db
    .prepare(
      `UPDATE mcp_oauth_states SET
         code_verifier_enc=?, discovery_json=?, client_json=?
       WHERE state_hash=?`,
    )
    .bind(
      next.code_verifier_enc,
      next.discovery_json,
      next.client_json,
      stateHash,
    )
    .run();
}

async function deleteState(
  db: Pick<D1Database, "prepare">,
  stateHash: string,
): Promise<void> {
  await db
    .prepare("DELETE FROM mcp_oauth_states WHERE state_hash=?")
    .bind(stateHash)
    .run();
}

export async function clearMcpOAuth(
  db: Pick<D1Database, "prepare">,
  userId: number,
  serverName: string,
): Promise<void> {
  await db
    .prepare(
      "DELETE FROM mcp_oauth_credentials WHERE user_id=? AND server_name=?",
    )
    .bind(userId, serverName)
    .run();
  await db
    .prepare("DELETE FROM mcp_oauth_states WHERE user_id=? AND server_name=?")
    .bind(userId, serverName)
    .run();
}

// ---- OAuth client provider -------------------------------------------------

interface DiscoveryLike {
  authorizationServerUrl?: string;
  resourceMetadata?: {
    resource?: string;
    authorization_servers?: string[];
  };
  authorizationServerMetadata?: {
    issuer?: string;
    authorization_endpoint?: string;
    token_endpoint?: string;
    registration_endpoint?: string;
  };
}

function validateDiscovery(
  state: OAuthDiscoveryState,
  host: TrustedHost,
): void {
  const discovery = state as DiscoveryLike;
  if (
    discovery.authorizationServerUrl !== host.publicOrigin ||
    discovery.authorizationServerMetadata?.issuer !== host.publicOrigin
  )
    throw new McpOAuthError(
      "mcp_oauth_issuer_mismatch",
      "OAuth 授权服务器不是当前配置的 Open Artifacts Host。",
      502,
    );
  if (discovery.resourceMetadata?.resource !== host.publicMcpUrl)
    throw new McpOAuthError(
      "mcp_oauth_resource_mismatch",
      "OAuth 资源地址不是当前配置的 Open Artifacts Host。",
      502,
    );
  if (
    !discovery.resourceMetadata.authorization_servers?.includes(
      host.publicOrigin,
    )
  )
    throw new McpOAuthError(
      "mcp_oauth_issuer_mismatch",
      "OAuth 授权服务器不是当前配置的 Open Artifacts Host。",
      502,
    );
  for (const endpoint of [
    discovery.authorizationServerMetadata?.authorization_endpoint,
    discovery.authorizationServerMetadata?.token_endpoint,
    discovery.authorizationServerMetadata?.registration_endpoint,
  ]) {
    if (!endpoint) continue;
    try {
      if (new URL(endpoint).origin !== host.publicOrigin)
        throw new Error("origin");
    } catch {
      throw new McpOAuthError(
        "mcp_oauth_issuer_mismatch",
        "OAuth 端点不在当前配置的 Open Artifacts Host。",
        502,
      );
    }
  }
}

interface ProviderOptions {
  db: Pick<D1Database, "prepare">;
  userId: number;
  serverName: string;
  host: TrustedHost;
  verifier?: string;
  flow?: { state: string; stateHash: string };
  now?: () => Date;
  signal?: AbortSignal;
}

export class McpOAuthProvider implements OAuthClientProvider {
  readonly #db: Pick<D1Database, "prepare">;
  readonly #userId: number;
  readonly #serverName: string;
  readonly #host: TrustedHost;
  readonly #flow?: { state: string; stateHash: string };
  readonly #now: () => Date;
  #resource?: string;
  #tokens?: StoredOAuthTokens;
  #verifier?: string;
  authorizationUrl?: string;

  constructor(options: ProviderOptions) {
    this.#db = options.db;
    this.#userId = options.userId;
    this.#serverName = options.serverName;
    this.#host = options.host;
    this.#flow = options.flow;
    this.#verifier = options.verifier;
    this.#now = options.now ?? (() => new Date());
  }

  get host(): TrustedHost {
    return this.#host;
  }

  get redirectUrl(): string {
    return `${this.#host.publicOrigin}${MCP_OAUTH_CALLBACK_PATH}`;
  }

  get clientMetadata(): OAuthClientMetadata {
    return {
      client_name: "Four Plans",
      redirect_uris: [this.redirectUrl],
      grant_types: ["authorization_code", "refresh_token"],
      response_types: ["code"],
      token_endpoint_auth_method: "none",
      scope: MCP_OAUTH_SCOPE,
    } as OAuthClientMetadata;
  }

  state(): string {
    if (!this.#flow)
      throw new Error("OAuth state is only for an authorization flow");
    return this.#flow.state;
  }

  validateResourceURL(
    _serverUrl: string | URL,
    resource?: string,
  ): Promise<URL | undefined> {
    if (resource !== undefined && resource !== this.#host.publicMcpUrl)
      return Promise.reject(
        new McpOAuthError(
          "mcp_oauth_resource_mismatch",
          "OAuth 资源地址不是当前配置的 Open Artifacts Host。",
          502,
        ),
      );
    return Promise.resolve(new URL(this.#host.publicMcpUrl));
  }

  async clientInformation(_ctx?: {
    issuer: string;
  }): Promise<StoredOAuthClientInformation | undefined> {
    let text = "";
    if (this.#flow) {
      const state = await loadState(this.#db, this.#flow.stateHash);
      text = state?.client_json ?? "";
    }
    if (!text)
      text =
        (await loadCredential(this.#db, this.#userId, this.#serverName))
          ?.client_json ?? "";
    if (!text) return undefined;
    try {
      return JSON.parse(text) as StoredOAuthClientInformation;
    } catch {
      return undefined;
    }
  }

  async saveClientInformation(
    information: StoredOAuthClientInformation,
    ctx?: { issuer: string },
  ): Promise<void> {
    const json = JSON.stringify(information);
    if (this.#flow) {
      await updateState(this.#db, this.#flow.stateHash, { client_json: json });
    }
    await this.#saveFields({
      issuer: ctx?.issuer ?? information.issuer,
      clientJson: json,
    });
  }

  async tokens(_ctx?: {
    issuer: string;
  }): Promise<StoredOAuthTokens | undefined> {
    if (this.#flow) return undefined;
    if (this.#tokens) return this.#tokens;
    const row = await loadCredential(this.#db, this.#userId, this.#serverName);
    if (!row?.tokens_enc) return undefined;
    try {
      const tokens = JSON.parse(
        await unseal(this.#db, this.#userId, this.#serverName, row.tokens_enc),
      ) as StoredOAuthTokens;
      this.#tokens = tokens;
      return tokens;
    } catch {
      await this.#markNeedsReauth();
      return undefined;
    }
  }

  async saveTokens(
    tokens: StoredOAuthTokens,
    ctx?: { issuer: string },
  ): Promise<void> {
    const expiresAt =
      typeof tokens.expires_in === "number" && tokens.expires_in > 0
        ? this.#now().getTime() + tokens.expires_in * 1000
        : undefined;
    const stored = { ...tokens, expires_at: expiresAt };
    const encrypted = await seal(
      this.#db,
      this.#userId,
      this.#serverName,
      JSON.stringify(stored),
    );
    this.#tokens = stored as StoredOAuthTokens;
    await this.#saveFields({
      issuer: tokens.issuer ?? ctx?.issuer,
      tokensEnc: encrypted,
      needsReauth: 0,
    });
  }

  async invalidateCredentials(
    scope: "all" | "client" | "tokens" | "verifier" | "discovery",
  ): Promise<void> {
    this.#tokens = undefined;
    if (this.#flow) {
      const patch: Partial<
        Pick<StateRow, "client_json" | "discovery_json" | "code_verifier_enc">
      > = {};
      if (scope === "all" || scope === "client") patch.client_json = "";
      if (scope === "all" || scope === "discovery") patch.discovery_json = "";
      if (scope === "all" || scope === "verifier") patch.code_verifier_enc = "";
      if (Object.keys(patch).length)
        await updateState(this.#db, this.#flow.stateHash, patch);
      return;
    }
    const row = await loadCredential(this.#db, this.#userId, this.#serverName);
    if (!row) return;
    const next = { ...row };
    if (scope === "all" || scope === "client") next.client_json = "";
    if (scope === "all" || scope === "discovery") next.discovery_json = "";
    if (scope === "all" || scope === "tokens") {
      next.tokens_enc = "";
      next.needs_reauth = 1;
    }
    next.updated_at = this.#now().toISOString();
    await upsertCredential(this.#db, next);
  }

  async saveCodeVerifier(codeVerifier: string): Promise<void> {
    if (!this.#flow) throw new Error("OAuth verifier needs a flow");
    this.#verifier = codeVerifier;
    const encrypted = await seal(
      this.#db,
      this.#userId,
      this.#serverName,
      codeVerifier,
    );
    await updateState(this.#db, this.#flow.stateHash, {
      code_verifier_enc: encrypted,
    });
  }

  async codeVerifier(): Promise<string> {
    if (this.#verifier) return this.#verifier;
    if (!this.#flow) throw new Error("OAuth verifier needs a flow");
    const state = await loadState(this.#db, this.#flow.stateHash);
    if (!state?.code_verifier_enc) throw new Error("OAuth verifier is missing");
    this.#verifier = await unseal(
      this.#db,
      this.#userId,
      this.#serverName,
      state.code_verifier_enc,
    );
    return this.#verifier;
  }

  async redirectToAuthorization(authorizationUrl: URL): Promise<void> {
    if (this.#flow) {
      if (
        authorizationUrl.origin !== this.#host.publicOrigin ||
        authorizationUrl.pathname !== "/oauth/authorize"
      )
        throw new McpOAuthError(
          "mcp_oauth_invalid_endpoint",
          "OAuth 授权地址无效。",
          502,
        );
      this.authorizationUrl = authorizationUrl.toString();
      return;
    }
    await this.#markNeedsReauth();
    throw new McpOAuthReauthRequired();
  }

  async saveResourceUrl(resourceUrl: string): Promise<void> {
    this.#resource = resourceUrl;
    await this.#saveFields({ resource: resourceUrl });
  }

  async saveDiscoveryState(state: OAuthDiscoveryState): Promise<void> {
    validateDiscovery(state, this.#host);
    const json = JSON.stringify(state);
    if (this.#flow)
      await updateState(this.#db, this.#flow.stateHash, {
        discovery_json: json,
      });
    await this.#saveFields({
      issuer:
        (state as DiscoveryLike).authorizationServerMetadata?.issuer ??
        this.#host.publicOrigin,
      resource:
        (state as DiscoveryLike).resourceMetadata?.resource ??
        this.#resource ??
        this.#host.publicMcpUrl,
      discoveryJson: json,
    });
  }

  async discoveryState(): Promise<OAuthDiscoveryState | undefined> {
    let text = "";
    if (this.#flow) {
      const state = await loadState(this.#db, this.#flow.stateHash);
      text = state?.discovery_json ?? "";
    }
    if (!text)
      text =
        (await loadCredential(this.#db, this.#userId, this.#serverName))
          ?.discovery_json ?? "";
    if (!text) return undefined;
    try {
      const parsed = JSON.parse(text) as OAuthDiscoveryState;
      validateDiscovery(parsed, this.#host);
      return parsed;
    } catch {
      return undefined;
    }
  }

  async markNeedsReauth(): Promise<void> {
    await this.#markNeedsReauth();
  }

  secretValues(): string[] {
    const tokens = this.#tokens;
    return [
      ...(tokens?.access_token ? [tokens.access_token] : []),
      ...(tokens?.refresh_token ? [tokens.refresh_token] : []),
      ...(this.#verifier ? [this.#verifier] : []),
    ];
  }

  async accessToken(serverUrl: string, fetchFn: FetchLike): Promise<string> {
    let tokens = await this.tokens();
    if (!tokens) throw new McpOAuthRequired();
    const expiresAt = (tokens as StoredOAuthTokens & { expires_at?: number })
      .expires_at;
    if (
      tokens.refresh_token &&
      typeof expiresAt === "number" &&
      this.#now().getTime() >= expiresAt - 60_000
    ) {
      try {
        const result = await auth(this, {
          serverUrl,
          scope: MCP_OAUTH_SCOPE,
          fetchFn,
        });
        if (result !== "AUTHORIZED") throw new McpOAuthReauthRequired();
      } catch (error) {
        await this.#markNeedsReauth();
        if (error instanceof McpOAuthError) throw error;
        throw new McpOAuthError(
          "mcp_oauth_refresh_failed",
          "Open Artifacts 授权刷新失败，请重新授权。",
          401,
          { cause: error },
        );
      }
      tokens = await this.tokens();
    }
    if (!tokens?.access_token) throw new McpOAuthRequired();
    return tokens.access_token;
  }

  async #markNeedsReauth(): Promise<void> {
    const row = await loadCredential(this.#db, this.#userId, this.#serverName);
    if (!row) return;
    await upsertCredential(this.#db, {
      ...row,
      needs_reauth: 1,
      updated_at: this.#now().toISOString(),
    });
  }

  async #saveFields(fields: {
    issuer?: string;
    resource?: string;
    clientJson?: string;
    discoveryJson?: string;
    tokensEnc?: string;
    needsReauth?: number;
  }): Promise<void> {
    const existing = await loadCredential(
      this.#db,
      this.#userId,
      this.#serverName,
    );
    const issuer = fields.issuer ?? existing?.issuer ?? "";
    const bindingChanged =
      !existing ||
      existing.issuer !== issuer ||
      existing.public_origin !== this.#host.publicOrigin ||
      existing.internal_origin !== this.#host.internalOrigin;
    const now = this.#now().toISOString();
    await upsertCredential(this.#db, {
      user_id: this.#userId,
      server_name: this.#serverName,
      issuer,
      public_origin: this.#host.publicOrigin,
      internal_origin: this.#host.internalOrigin,
      resource: fields.resource ?? (bindingChanged ? "" : existing.resource),
      client_json:
        fields.clientJson ?? (bindingChanged ? "" : existing.client_json),
      discovery_json:
        fields.discoveryJson ?? (bindingChanged ? "" : existing.discovery_json),
      tokens_enc:
        fields.tokensEnc ?? (bindingChanged ? "" : existing.tokens_enc),
      needs_reauth:
        fields.needsReauth ?? (bindingChanged ? 0 : existing.needs_reauth),
      created_at: existing?.created_at ?? now,
      updated_at: now,
    });
  }
}

/** The runtime auth provider the MCP transport uses for OAuth servers. */
function runtimeAuthProvider(
  provider: McpOAuthProvider,
  fetchFn: FetchLike,
): AuthProvider {
  const serverUrl = provider.host.publicMcpUrl;
  return {
    token: () => provider.accessToken(serverUrl, fetchFn),
    async onUnauthorized(ctx) {
      try {
        const { resourceMetadataUrl, scope } = extractWWWAuthenticateParams(
          ctx.response,
        );
        const result = await auth(provider, {
          serverUrl,
          resourceMetadataUrl,
          scope: scope ?? MCP_OAUTH_SCOPE,
          fetchFn,
        });
        if (result !== "AUTHORIZED") throw new McpOAuthReauthRequired();
      } catch (error) {
        await provider.markNeedsReauth();
        if (error instanceof McpOAuthError) throw error;
        throw new McpOAuthError(
          "mcp_oauth_refresh_failed",
          "Open Artifacts 授权刷新失败，请重新授权。",
          401,
          { cause: error },
        );
      }
    },
  };
}

export interface RuntimeOAuth {
  provider: McpOAuthProvider;
  host: TrustedHost;
  fetchFn: FetchLike;
  authProvider: AuthProvider;
}

/**
 * Builds the OAuth runtime for one server. Returns null when the server does
 * not use OAuth; throws a clear reauthorization error when credentials are
 * missing or no longer match the configured Host.
 */
export async function runtimeOAuthFor(
  server: { url: string; auth?: unknown },
  name: string,
  context: McpOAuthContext | undefined,
  signal?: AbortSignal,
  now: () => Date = () => new Date(),
): Promise<RuntimeOAuth | null> {
  if (server.auth !== "oauth") return null;
  if (!context)
    throw new McpOAuthRequired(
      "OAuth 授权需要 MCP 认证上下文，请更新聊天入口的 MCP 连接参数。",
    );
  const userId = context.userId ?? 1;
  const row = await loadCredential(context.db, userId, name);
  if (!row)
    throw new McpOAuthRequired(
      "尚未授权 Open Artifacts，请在 MCP 设置中完成授权。",
    );
  if (
    row.needs_reauth ||
    parseOpenArtifactsOrigin(context.openArtifactsOrigin)?.origin !==
      row.internal_origin
  )
    throw new McpOAuthReauthRequired();
  if (!row.tokens_enc)
    throw new McpOAuthRequired(
      "尚未完成 Open Artifacts 授权，请在 MCP 设置中完成授权。",
    );
  const host = trustedHostForStored(
    server,
    row.public_origin,
    row.internal_origin,
  );
  if (!host)
    throw new McpOAuthRequired(
      "OAuth 授权与当前 MCP 服务地址不匹配，请重新授权。",
    );
  const provider = new McpOAuthProvider({
    db: context.db,
    userId,
    serverName: name,
    host,
    now,
  });
  const fetchFn = createHostFetch(host, signal);
  return {
    provider,
    host,
    fetchFn,
    authProvider: runtimeAuthProvider(provider, fetchFn),
  };
}

// ---- Authorization routes --------------------------------------------------

function safeReturnTo(value: unknown, origin: string): string {
  const fallback = `${origin}/`;
  if (typeof value !== "string" || !value.trim()) return fallback;
  try {
    const url = new URL(value);
    if (url.origin !== origin) return fallback;
    return url.href;
  } catch {
    return fallback;
  }
}

function appendOAuthOutcome(returnTo: string, outcome: "connected" | "failed") {
  const url = new URL(returnTo);
  url.searchParams.set("mcp_oauth", outcome);
  return url.href;
}

export async function startMcpOAuth(options: {
  db: Pick<D1Database, "prepare">;
  env: McpOAuthEnv;
  userId: number;
  serverName: string;
  server: { url: string; auth?: unknown };
  requestOrigin: string;
  returnTo?: unknown;
  signal?: AbortSignal;
  now?: () => Date;
}): Promise<{ authorizationUrl: string }> {
  const host = trustedHostForRequest(
    options.server,
    options.requestOrigin,
    options.env,
  );
  if (!host)
    throw new McpOAuthError(
      "mcp_oauth_untrusted_host",
      "只能为当前配置的 Open Artifacts Host 发起 OAuth 授权。",
      400,
    );
  const returnTo = safeReturnTo(options.returnTo, host.publicOrigin);
  const now = options.now ?? (() => new Date());
  const state = randomToken(32);
  const stateHash = await hash(state);
  const stamp = now().toISOString();
  const expiresAt = new Date(
    now().getTime() + MCP_OAUTH_STATE_TTL_MS,
  ).toISOString();
  await options.db
    .prepare("DELETE FROM mcp_oauth_states WHERE expires_at<=?")
    .bind(stamp)
    .run();
  await options.db
    .prepare(
      `INSERT INTO mcp_oauth_states
         (state_hash, user_id, server_name, public_origin, internal_origin,
          return_to, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      stateHash,
      options.userId,
      options.serverName,
      host.publicOrigin,
      host.internalOrigin,
      returnTo,
      expiresAt,
      stamp,
    )
    .run();
  const provider = new McpOAuthProvider({
    db: options.db,
    userId: options.userId,
    serverName: options.serverName,
    host,
    flow: { state, stateHash },
    now,
    signal: options.signal,
  });
  const fetchFn = createHostFetch(host, options.signal);
  try {
    const result = await auth(provider, {
      serverUrl: host.publicMcpUrl,
      scope: MCP_OAUTH_SCOPE,
      fetchFn,
      forceReauthorization: true,
    });
    const authorizationUrl = provider.authorizationUrl;
    if (result !== "REDIRECT" || !authorizationUrl)
      throw new McpOAuthError(
        "mcp_oauth_start_failed",
        "OAuth 授权启动失败，请稍后重试。",
        502,
      );
    return { authorizationUrl };
  } catch (error) {
    await deleteState(options.db, stateHash).catch(() => undefined);
    const secrets = [state, ...provider.secretValues()];
    logger.warn({
      event: "mcp.oauth_start_failed",
      server: options.serverName,
      ...errorFields(error, secrets),
    });
    if (error instanceof McpOAuthError)
      throw new McpOAuthError(error.code, error.message, error.status, {
        cause: error,
        secrets,
      });
    throw new McpOAuthError(
      "mcp_oauth_start_failed",
      "OAuth 授权启动失败，请稍后重试。",
      502,
      { cause: error, secrets },
    );
  }
}

export async function completeMcpOAuth(options: {
  db: Pick<D1Database, "prepare">;
  env: McpOAuthEnv;
  userId: number;
  query: {
    state?: string;
    code?: string;
    iss?: string;
    error?: string;
    error_description?: string;
  };
  requestOrigin: string;
  signal?: AbortSignal;
  now?: () => Date;
}): Promise<{ returnTo: string; outcome: "connected" | "failed" }> {
  const { db, userId, query } = options;
  const state = typeof query.state === "string" ? query.state : "";
  if (!/^[0-9a-f]{64}$/.test(state))
    throw new HttpError(400, "OAuth 授权状态无效", "mcp_oauth_invalid_state");
  const stateHash = await hash(state);
  const row = await db
    .prepare("DELETE FROM mcp_oauth_states WHERE state_hash=? RETURNING *")
    .bind(stateHash)
    .first<StateRow>();
  if (!row)
    throw new HttpError(400, "OAuth 授权状态无效", "mcp_oauth_invalid_state");

  if (row.user_id !== userId)
    throw new HttpError(
      403,
      "OAuth 授权状态不属于当前账号",
      "mcp_oauth_wrong_user",
    );
  const now = options.now ?? (() => new Date());
  if (Date.parse(row.expires_at) <= now().getTime())
    throw new HttpError(400, "OAuth 授权已超时", "mcp_oauth_expired");
  if (row.public_origin !== options.requestOrigin)
    throw new HttpError(400, "OAuth 授权来源不匹配", "mcp_oauth_origin");
  const secrets = [state, query.code ?? "", query.error_description ?? ""];
  const fallback = safeReturnTo(row.return_to, row.public_origin);
  if (query.error || !query.code) {
    logger.warn({
      event: "mcp.oauth_callback_denied",
      server: row.server_name,
      reason: redactLogText(query.error ?? "missing_code", secrets),
    });
    return {
      returnTo: appendOAuthOutcome(fallback, "failed"),
      outcome: "failed",
    };
  }
  let provider: McpOAuthProvider | undefined;
  try {
    const current = parseOpenArtifactsOrigin(options.env.OPEN_ARTIFACTS_ORIGIN);
    if (!current || current.origin !== row.internal_origin)
      throw new McpOAuthError(
        "mcp_oauth_untrusted_host",
        "OAuth 回调时 Host 配置已变化，请重新授权。",
        400,
      );
    const config = await loadMcpServerConfig(db, row.server_name);
    const host = config
      ? trustedHostForStored(config, row.public_origin, row.internal_origin)
      : null;
    if (!host)
      throw new McpOAuthError(
        "mcp_oauth_untrusted_host",
        "OAuth 回调时 MCP 服务配置已变化，请重新授权。",
        400,
      );
    provider = new McpOAuthProvider({
      db,
      userId,
      serverName: row.server_name,
      host,
      verifier: await unseal(
        db,
        userId,
        row.server_name,
        row.code_verifier_enc,
      ),
      now,
      signal: options.signal,
    });
    const fetchFn = createHostFetch(host, options.signal);
    const result = await auth(provider, {
      serverUrl: host.publicMcpUrl,
      authorizationCode: query.code,
      iss: query.iss,
      scope: MCP_OAUTH_SCOPE,
      fetchFn,
    });
    if (result !== "AUTHORIZED")
      throw new McpOAuthError(
        "mcp_oauth_callback_failed",
        "OAuth 授权未完成，请重试。",
        502,
      );
    logger.info({
      event: "mcp.oauth_connected",
      server: row.server_name,
      userId,
    });
    return {
      returnTo: appendOAuthOutcome(fallback, "connected"),
      outcome: "connected",
    };
  } catch (error) {
    logger.warn({
      event: "mcp.oauth_callback_failed",
      server: row.server_name,
      ...errorFields(error, [...secrets, ...(provider?.secretValues() ?? [])]),
    });
    return {
      returnTo: appendOAuthOutcome(fallback, "failed"),
      outcome: "failed",
    };
  }
}

async function loadMcpServerConfig(
  db: Pick<D1Database, "prepare">,
  serverName: string,
): Promise<{ url: string; auth?: unknown } | null> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key='mcp_config'")
    .first<string>("value");
  if (!value) return null;
  try {
    const parsed = JSON.parse(value) as {
      mcpServers?: Record<string, { url?: unknown; auth?: unknown }>;
    };
    const server = parsed.mcpServers?.[serverName];
    if (!server || typeof server.url !== "string") return null;
    return { url: server.url, auth: server.auth };
  } catch {
    return null;
  }
}

export async function mcpOAuthStatuses(
  db: Pick<D1Database, "prepare">,
  env: McpOAuthEnv,
  userId: number,
  config: McpConfig,
  requestOrigin: string,
): Promise<Record<string, McpOAuthServerStatus>> {
  const out: Record<string, McpOAuthServerStatus> = {};
  for (const [name, raw] of Object.entries(config.mcpServers)) {
    if (!("url" in raw) || typeof raw.url !== "string" || raw.auth !== "oauth")
      continue;
    const server = { url: raw.url, auth: raw.auth };
    const host = trustedHostForRequest(server, requestOrigin, env);
    const status = {
      trusted: Boolean(host),
      authorized: false,
      reauthRequired: false,
      expiresAt: undefined as string | undefined,
    };
    out[name] = status;
    if (!host) continue;
    const row = await loadCredential(db, userId, name);
    if (!row) continue;
    if (
      row.public_origin !== host.publicOrigin ||
      row.internal_origin !== host.internalOrigin
    ) {
      status.reauthRequired = true;
      continue;
    }
    if (row.needs_reauth) {
      status.reauthRequired = true;
      continue;
    }
    if (!row.tokens_enc) continue;
    try {
      const tokens = JSON.parse(
        await unseal(db, userId, name, row.tokens_enc),
      ) as StoredOAuthTokens & { expires_at?: number };
      status.authorized = true;
      if (typeof tokens.expires_at === "number")
        status.expiresAt = new Date(tokens.expires_at).toISOString();
    } catch {
      status.reauthRequired = true;
    }
  }
  return out;
}
