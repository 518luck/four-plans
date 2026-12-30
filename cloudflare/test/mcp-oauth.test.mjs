import assert from "node:assert/strict";
import { test } from "vitest";
import { validateMcpConfig } from "../../shared/mcpConfig.mts";
import { runtimeOAuthFor } from "../src/mcpOAuth.ts";
import { fixture, origin } from "./fixture.mjs";
import { createOAuthMcpServer } from "./mcp-oauth-fixture.mjs";

const artifactConfig = (url, extra = {}) => ({
  mcpServers: {
    artifacts: {
      displayName: "Open Artifacts",
      url,
      auth: "oauth",
      allowedTools: ["Artifact"],
      ...extra,
    },
  },
});

async function startFixture(t, server) {
  const f = await fixture(t, {
    bindings: {
      BOOTSTRAP_TOKEN: "fixture-init-key",
      LOCAL_CHAT_KEEPALIVE: true,
      TEST_NOW: "",
      QUOTE_URL: "invalid-url",
      OPEN_ARTIFACTS_ORIGIN: server.origin,
    },
    outboundService: async (request) => {
      assert.ok(
        request.url.startsWith(server.origin),
        `unexpected outbound request: ${request.url}`,
      );
      const body =
        request.method === "GET" || request.method === "HEAD"
          ? undefined
          : await request.text();
      const headers = new Headers(request.headers);
      headers.delete("host");
      headers.delete("content-length");
      const forwarded = await fetch(request.url, {
        method: request.method,
        headers,
        body,
      });
      return new Response(forwarded.body, {
        status: forwarded.status,
        statusText: forwarded.statusText,
        headers: forwarded.headers,
      });
    },
  });
  await f.setup();
  return f;
}

async function authorize(f, server, returnTo = `${origin}/#settings`) {
  const start = await f.send("POST", "/api/settings/mcp/oauth/start", {
    server: "artifacts",
    returnTo,
  });
  assert.equal(start.status, 200, await start.clone().text());
  const { authorizationUrl } = await start.json();
  const publicUrl = new URL(authorizationUrl);
  assert.equal(publicUrl.origin, origin);
  assert.equal(publicUrl.pathname, "/oauth/authorize");
  assert.equal(publicUrl.searchParams.get("response_type"), "code");
  assert.equal(publicUrl.searchParams.get("code_challenge_method"), "S256");
  assert.ok(publicUrl.searchParams.get("code_challenge"));
  assert.equal(publicUrl.searchParams.get("resource"), `${origin}/mcp`);
  assert.equal(
    publicUrl.searchParams.get("scope"),
    "artifacts.read artifacts.write",
  );
  assert.equal(
    publicUrl.searchParams.get("redirect_uri"),
    `${origin}/api/settings/mcp/oauth/callback`,
  );
  // The browser follows this URL on the Host; the fake server only listens on
  // its internal origin, so use the same path and query there.
  const authorized = await fetch(
    new URL(publicUrl.pathname + publicUrl.search, server.origin),
    { redirect: "manual" },
  );
  assert.equal(authorized.status, 302);
  const callback = new URL(authorized.headers.get("location"));
  assert.equal(callback.origin, origin);
  assert.equal(callback.pathname, "/api/settings/mcp/oauth/callback");
  assert.equal(callback.searchParams.get("iss"), origin);
  const completed = await f.send("GET", callback.pathname + callback.search);
  assert.equal(completed.status, 302, await completed.clone().text());
  const redirected = new URL(completed.headers.get("location"));
  assert.equal(redirected.origin, origin);
  assert.equal(redirected.searchParams.get("mcp_oauth"), "connected");
  return {
    authorizationUrl,
    callback,
    redirected,
    tokenRequests: server.tokenRequests,
  };
}

test("OAuth config validation accepts auth oauth, rejects static headers and unknown modes", () => {
  assert.equal(
    validateMcpConfig(artifactConfig(`${origin}/mcp`)).mcpServers.artifacts
      .auth,
    "oauth",
  );
  assert.throws(
    () =>
      validateMcpConfig(
        artifactConfig(`${origin}/mcp`, {
          headers: { Authorization: "Bearer x" },
        }),
      ),
    /不能填写静态 headers/,
  );
  assert.throws(
    () =>
      validateMcpConfig({
        mcpServers: {
          artifacts: { url: `${origin}/mcp`, auth: "password" },
        },
      }),
    /auth 只能是 oauth/,
  );
});

test("OAuth 2.1 PKCE authorization stores encrypted tokens, uses them, refreshes, and asks to reauthorize", async (t) => {
  const server = await createOAuthMcpServer({ publicOrigin: origin });
  t.onTestFinished(() => server.close());
  const f = await startFixture(t, server);

  const config = await f.send(
    "PUT",
    "/api/settings/mcp",
    artifactConfig(`${origin}/mcp`),
  );
  assert.equal(config.status, 200, await config.clone().text());

  const before = await f.send("GET", "/api/settings/mcp/oauth");
  assert.equal(before.status, 200);
  assert.deepEqual(await before.json(), {
    servers: {
      artifacts: {
        trusted: true,
        authorized: false,
        reauthRequired: false,
      },
    },
  });

  const first = await authorize(f, server);
  assert.equal(server.tokenRequests.length, 1);
  assert.equal(server.tokenRequests[0].grant_type, "authorization_code");
  assert.equal(
    server.tokenRequests[0].redirect_uri,
    `${origin}/api/settings/mcp/oauth/callback`,
  );
  assert.ok(server.tokenRequests[0].code_verifier);
  assert.equal(server.registrations.length, 1);
  assert.deepEqual(server.registrations[0].redirect_uris, [
    `${origin}/api/settings/mcp/oauth/callback`,
  ]);
  assert.ok(server.tokenRequests[0].code_verifier.length >= 43);

  const accessToken = server.currentAccessToken();
  assert.ok(accessToken);
  const stored = await f.db
    .prepare(
      "SELECT tokens_enc, needs_reauth FROM mcp_oauth_credentials WHERE user_id=1 AND server_name='artifacts'",
    )
    .first();
  assert.ok(stored?.tokens_enc);
  assert.equal(stored.tokens_enc.includes(accessToken), false);
  assert.equal(stored.needs_reauth, 0);
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM mcp_oauth_states").first())
      .n,
    0,
  );
  assert.doesNotMatch(JSON.stringify(first), new RegExp(accessToken));

  const after = await f.send("GET", "/api/settings/mcp/oauth");
  const afterJson = await after.json();
  assert.equal(afterJson.servers.artifacts.authorized, true);
  assert.equal(afterJson.servers.artifacts.reauthRequired, false);
  assert.doesNotMatch(JSON.stringify(afterJson), new RegExp(accessToken));

  const discover = await f.send(
    "POST",
    "/api/settings/mcp/discover",
    artifactConfig(`${origin}/mcp`),
  );
  assert.equal(discover.status, 200, await discover.clone().text());
  const discovery = await discover.json();
  assert.equal(discovery.artifacts.error, undefined);
  assert.deepEqual(
    discovery.artifacts.tools.map(({ name }) => name),
    ["Artifact"],
  );
  const mcpRequests = server.requests.filter(({ url }) => url === "/mcp");
  assert.ok(mcpRequests.length >= 2);
  assert.ok(
    mcpRequests.every(
      ({ authorization }) => authorization === `Bearer ${accessToken}`,
    ),
  );

  // A 401 refreshes with the rotated refresh token and retries once.
  server.invalidateAccessTokens();
  const refreshed = await f.send(
    "POST",
    "/api/settings/mcp/discover",
    artifactConfig(`${origin}/mcp`),
  );
  assert.equal(refreshed.status, 200, await refreshed.clone().text());
  const refreshedJson = await refreshed.json();
  assert.equal(refreshedJson.artifacts.error, undefined);
  assert.ok(
    server.tokenRequests.some(
      ({ grant_type }) => grant_type === "refresh_token",
    ),
  );
  const newToken = server.currentAccessToken();
  assert.notEqual(newToken, accessToken);
  const refreshedStored = await f.db
    .prepare(
      "SELECT tokens_enc FROM mcp_oauth_credentials WHERE user_id=1 AND server_name='artifacts'",
    )
    .first();
  assert.equal(refreshedStored.tokens_enc.includes(newToken), false);

  // When refresh is revoked too, a 401 marks reauthorization as required.
  server.revokeAll();
  const failed = await f.send(
    "POST",
    "/api/settings/mcp/discover",
    artifactConfig(`${origin}/mcp`),
  );
  assert.equal(failed.status, 200, await failed.clone().text());
  const failedJson = await failed.json();
  assert.deepEqual(failedJson.artifacts.tools, []);
  assert.match(failedJson.artifacts.error, /重新授权/);
  const reauth = await f.send("GET", "/api/settings/mcp/oauth");
  const reauthJson = await reauth.json();
  assert.equal(reauthJson.servers.artifacts.trusted, true);
  assert.equal(reauthJson.servers.artifacts.authorized, false);
  assert.equal(reauthJson.servers.artifacts.reauthRequired, true);

  // Reauthorizing starts a fresh flow and replaces the credential.
  const second = await authorize(f, server);
  assert.notEqual(
    second.callback.searchParams.get("code"),
    first.callback.searchParams.get("code"),
  );
  const recovered = await f.send("GET", "/api/settings/mcp/oauth");
  assert.equal((await recovered.json()).servers.artifacts.authorized, true);
  const reauthorized = await f.send(
    "POST",
    "/api/settings/mcp/discover",
    artifactConfig(`${origin}/mcp`),
  );
  assert.equal(reauthorized.status, 200);
  assert.equal((await reauthorized.json()).artifacts.error, undefined);
});

test("only the trusted Host may authorize; config changes clear credentials and bad states are refused", async (t) => {
  const server = await createOAuthMcpServer({ publicOrigin: origin });
  t.onTestFinished(() => server.close());
  const f = await startFixture(t, server);

  const untrusted = "https://evil.example/mcp";
  const saved = await f.send(
    "PUT",
    "/api/settings/mcp",
    artifactConfig(untrusted),
  );
  assert.equal(saved.status, 200, await saved.clone().text());
  const status = await f.send("GET", "/api/settings/mcp/oauth");
  assert.deepEqual(await status.json(), {
    servers: {
      artifacts: {
        trusted: false,
        authorized: false,
        reauthRequired: false,
      },
    },
  });
  const requestsBefore = server.requests.length;
  const refused = await f.send("POST", "/api/settings/mcp/oauth/start", {
    server: "artifacts",
    returnTo: `${origin}/`,
  });
  assert.equal(refused.status, 400);
  assert.equal((await refused.json()).code, "mcp_oauth_untrusted_host");
  assert.equal(server.requests.length, requestsBefore);

  const headers = await f.send(
    "PUT",
    "/api/settings/mcp",
    artifactConfig(`${origin}/mcp`, { headers: { "X-Test": "1" } }),
  );
  assert.equal(headers.status, 400);
  assert.match(await headers.text(), /不能填写静态 headers/);

  await f.send("PUT", "/api/settings/mcp", artifactConfig(`${origin}/mcp`));
  const started = await f.send("POST", "/api/settings/mcp/oauth/start", {
    server: "artifacts",
    returnTo: "https://evil.example/",
  });
  assert.equal(started.status, 200);
  const runtime = (openArtifactsOrigin) =>
    runtimeOAuthFor(
      artifactConfig(`${origin}/mcp`).mcpServers.artifacts,
      "artifacts",
      {
        db: f.db,
        openArtifactsOrigin,
      },
    );
  // Registration alone must not make an unfinished login usable by chat.
  await assert.rejects(runtime(server.origin), { code: "mcp_oauth_required" });
  // The return target is restricted to the portal origin.
  const authorizationUrl = new URL((await started.json()).authorizationUrl);
  const authorized = await fetch(
    new URL(authorizationUrl.pathname + authorizationUrl.search, server.origin),
    { redirect: "manual" },
  );
  const callback = new URL(authorized.headers.get("location"));
  const completed = await f.send("GET", callback.pathname + callback.search);
  assert.equal(completed.status, 302);
  assert.equal(new URL(completed.headers.get("location")).origin, origin);

  // An old binding must not be used after an operator disables or moves the Host.
  for (const changedOrigin of [undefined, "https://changed.example"]) {
    await assert.rejects(runtime(changedOrigin), {
      code: "mcp_oauth_reauth_required",
    });
  }

  // A state can be used once.
  const replay = await f.send("GET", callback.pathname + callback.search);
  assert.equal(replay.status, 400);
  assert.match(await replay.text(), /mcp_oauth_invalid_state/);

  // Changing the connection URL invalidates the authorization.
  const changed = await f.send(
    "PUT",
    "/api/settings/mcp",
    artifactConfig(`${origin}/other`),
  );
  assert.equal(changed.status, 200, await changed.clone().text());
  assert.equal(
    (
      await f.db
        .prepare("SELECT COUNT(*) AS n FROM mcp_oauth_credentials")
        .first()
    ).n,
    0,
  );
  assert.equal(
    (await f.db.prepare("SELECT COUNT(*) AS n FROM mcp_oauth_states").first())
      .n,
    0,
  );
});
