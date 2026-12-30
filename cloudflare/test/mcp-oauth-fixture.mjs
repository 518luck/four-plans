import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { artifactToolDefinition } from "./chat-artifacts-agent-fixture.mjs";

const sha256 = (value) => createHash("sha256").update(value).digest("hex");

/**
 * A test-only OAuth 2.1 + PKCE + MCP server shaped like the Open Artifacts
 * Host. It is not the upstream Host: it lets the Worker tests exercise OAuth
 * discovery, dynamic client registration, the authorization redirect, code
 * exchange, refresh, 401 reauthorization and bearer MCP calls without any real
 * credential or external service.
 */
export async function createOAuthMcpServer({
  publicOrigin,
  expiresIn = 3600,
  initialExpiresIn,
} = {}) {
  const clients = new Map();
  const codes = new Map();
  const access = new Map();
  const refresh = new Map();
  const requests = [];
  const tokenRequests = [];
  const authorizationRequests = [];
  const registrations = [];
  const files = new Map([
    ["project/deck.json", '{"v":5,"title":"季度复盘"}\n'],
    [
      "project/slides/cover.html",
      '<section id="cover"><h2>季度复盘</h2><p class="time">10:00</p></section>\n',
    ],
  ]);
  let tokenCounter = 0;

  function issueTokens(clientId, scope) {
    const accessToken = `at_${randomBytes(18).toString("base64url")}`;
    const refreshToken = `rt_${randomBytes(18).toString("base64url")}`;
    const ttl =
      tokenCounter === 0 && typeof initialExpiresIn === "number"
        ? initialExpiresIn
        : expiresIn;
    tokenCounter++;
    access.set(accessToken, { clientId, active: true, issuedAt: Date.now() });
    refresh.set(refreshToken, { clientId, active: true });
    return {
      access_token: accessToken,
      token_type: "Bearer",
      expires_in: ttl,
      refresh_token: refreshToken,
      scope,
    };
  }

  function currentAccessToken() {
    const active = [...access.entries()].filter(([, value]) => value.active);
    return active.at(-1)?.[0];
  }

  function activeMetadata() {
    return {
      resource: `${publicOrigin}/mcp`,
      authorization_servers: [publicOrigin],
      scopes_supported: ["artifacts.read", "artifacts.write"],
    };
  }

  function authorizationMetadata() {
    return {
      issuer: publicOrigin,
      authorization_endpoint: `${publicOrigin}/oauth/authorize`,
      token_endpoint: `${publicOrigin}/oauth/token`,
      registration_endpoint: `${publicOrigin}/oauth/register`,
      response_types_supported: ["code"],
      grant_types_supported: ["authorization_code", "refresh_token"],
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      scopes_supported: ["artifacts.read", "artifacts.write"],
      authorization_response_iss_parameter_supported: true,
    };
  }

  const json = (response, status, body, headers = {}) => {
    response.writeHead(status, {
      "content-type": "application/json",
      ...headers,
    });
    response.end(JSON.stringify(body));
  };

  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const rawBody = Buffer.concat(chunks).toString("utf8");
    const url = new URL(request.url, `http://127.0.0.1`);
    requests.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization ?? null,
      body: rawBody,
    });

    const path = url.pathname;
    if (
      path === "/.well-known/oauth-protected-resource/mcp" ||
      path === "/.well-known/oauth-protected-resource"
    ) {
      json(response, 200, activeMetadata());
      return;
    }
    if (
      path === "/.well-known/oauth-authorization-server" ||
      path === "/.well-known/openid-configuration"
    ) {
      json(response, 200, authorizationMetadata());
      return;
    }
    if (path === "/oauth/register" && request.method === "POST") {
      const body = JSON.parse(rawBody || "{}");
      if (!Array.isArray(body.redirect_uris) || !body.redirect_uris.length) {
        json(response, 400, { error: "invalid_redirect_uri" });
        return;
      }
      const clientId = `client-${clients.size + 1}`;
      const client = {
        client_id: clientId,
        client_name: body.client_name ?? "MCP Client",
        redirect_uris: body.redirect_uris,
        token_endpoint_auth_method: "none",
        grant_types: body.grant_types ?? [
          "authorization_code",
          "refresh_token",
        ],
        response_types: body.response_types ?? ["code"],
        scope: body.scope,
      };
      clients.set(clientId, client);
      registrations.push(body);
      json(response, 201, client);
      return;
    }
    if (path === "/oauth/authorize" && request.method === "GET") {
      const query = Object.fromEntries(url.searchParams);
      authorizationRequests.push(query);
      const client = clients.get(query.client_id);
      if (
        query.response_type !== "code" ||
        !client ||
        !client.redirect_uris.includes(query.redirect_uri) ||
        query.code_challenge_method !== "S256" ||
        !query.code_challenge ||
        query.resource !== `${publicOrigin}/mcp`
      ) {
        json(response, 400, { error: "invalid_request" });
        return;
      }
      const code = randomBytes(18).toString("base64url");
      codes.set(code, {
        clientId: query.client_id,
        redirectUri: query.redirect_uri,
        challenge: query.code_challenge,
        resource: query.resource,
        scope: query.scope,
        used: false,
      });
      const location = new URL(query.redirect_uri);
      location.searchParams.set("code", code);
      location.searchParams.set("state", query.state);
      location.searchParams.set("iss", publicOrigin);
      response.writeHead(302, { location: location.href }).end();
      return;
    }
    if (path === "/oauth/token" && request.method === "POST") {
      const form = new URLSearchParams(rawBody);
      const grantType = form.get("grant_type");
      const clientId = form.get("client_id");
      tokenRequests.push({
        grant_type: grantType,
        client_id: clientId,
        code: form.get("code"),
        refresh_token: form.get("refresh_token"),
        code_verifier: form.get("code_verifier"),
        redirect_uri: form.get("redirect_uri"),
      });
      if (grantType === "authorization_code") {
        const recorded = codes.get(form.get("code"));
        if (
          !recorded ||
          recorded.used ||
          recorded.clientId !== clientId ||
          recorded.redirectUri !== form.get("redirect_uri")
        ) {
          json(response, 400, { error: "invalid_grant" });
          return;
        }
        const verifier = form.get("code_verifier") ?? "";
        const challenge = createHash("sha256")
          .update(verifier)
          .digest("base64url");
        if (challenge !== recorded.challenge) {
          json(response, 400, { error: "invalid_grant" });
          return;
        }
        recorded.used = true;
        codes.delete(form.get("code"));
        json(
          response,
          200,
          issueTokens(
            clientId,
            recorded.scope ?? "artifacts.read artifacts.write",
          ),
        );
        return;
      }
      if (grantType === "refresh_token") {
        const recorded = refresh.get(form.get("refresh_token"));
        if (!recorded || !recorded.active || recorded.clientId !== clientId) {
          json(response, 400, { error: "invalid_grant" });
          return;
        }
        recorded.active = false;
        const tokens = issueTokens(clientId, "artifacts.read artifacts.write");
        // The old refresh token is rotated; the new one is in the answer.
        json(response, 200, tokens);
        return;
      }
      json(response, 400, { error: "unsupported_grant_type" });
      return;
    }
    if (path !== "/mcp") {
      json(response, 404, { error: "not_found" });
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    const auth = request.headers.authorization ?? "";
    const token = /^Bearer\s+(\S+)$/i.exec(auth)?.[1];
    const granted = token ? access.get(token) : undefined;
    if (!granted?.active) {
      json(
        response,
        401,
        {
          error: "unauthorized",
          error_description:
            "Sign in: this server needs an OAuth access token.",
        },
        {
          "www-authenticate": `Bearer resource_metadata="${publicOrigin}/.well-known/oauth-protected-resource/mcp", scope="artifacts.read artifacts.write"`,
        },
      );
      return;
    }
    let body;
    try {
      body = JSON.parse(rawBody || "{}");
    } catch {
      json(response, 400, { error: "invalid_json" });
      return;
    }
    if (body.method === "notifications/initialized") {
      response.writeHead(202).end();
      return;
    }
    const rpc = (result) =>
      json(response, 200, { jsonrpc: "2.0", id: body.id, result });
    if (body.method === "initialize") {
      rpc({
        protocolVersion: body.params?.protocolVersion ?? "2025-06-18",
        capabilities: { tools: {} },
        serverInfo: { name: "oauth-fixture", version: "0.0.0-test" },
      });
      return;
    }
    if (body.method === "tools/list") {
      rpc({
        tools: [
          artifactToolDefinition,
          { ...artifactToolDefinition, name: "ArtifactData" },
        ],
      });
      return;
    }
    if (body.method === "tools/call") {
      const args = body.params?.arguments ?? {};
      if (body.params?.name !== "Artifact") {
        rpc({
          content: [{ type: "text", text: "No such tool." }],
          isError: true,
        });
        return;
      }
      if (args.action === "read") {
        const content = files.get(args.path);
        const result =
          content === undefined
            ? { error: { code: "not_found", message: `No file ${args.path}.` } }
            : {
                path: args.path,
                bytes: Buffer.byteLength(content),
                sha256: sha256(content),
                content,
              };
        rpc({
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          isError: false,
        });
        return;
      }
      rpc({
        content: [
          {
            type: "text",
            text: JSON.stringify({ error: { code: "invalid_argument" } }),
          },
        ],
        isError: true,
      });
      return;
    }
    json(response, 400, { error: "bad_request" });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;

  return {
    origin,
    publicOrigin,
    url: `${publicOrigin}/mcp`,
    clients,
    access,
    refresh,
    requests,
    tokenRequests,
    authorizationRequests,
    registrations,
    currentAccessToken,
    invalidateAccessTokens() {
      for (const value of access.values()) value.active = false;
    },
    revokeAll() {
      for (const value of access.values()) value.active = false;
      for (const value of refresh.values()) value.active = false;
    },
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
