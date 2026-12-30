import assert from "node:assert/strict";
import { afterAll, beforeAll, describe, test } from "vitest";
import { fixture, origin } from "./fixture.mjs";
import {
  hasHostSource,
  hostSource,
  startRealHost,
} from "./chat-artifacts-agent-fixture.mjs";

const available = await hasHostSource();
if (!available)
  console.warn(
    `mcp-oauth-host skipped: no pinned Host source at ${hostSource()}`,
  );

// Exercise the Worker proxy and the same cookies used by the browser.
async function hostLogin(f, host) {
  const response = await f.mf.dispatchFetch(origin + "/auth/owner-key", {
    method: "POST",
    redirect: "manual",
    headers: {
      origin,
      cookie: f.cookie,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: new URLSearchParams({
      key: host.ownerKey,
      return_to: "/",
    }).toString(),
  });
  assert.equal(response.status, 303);
  return [
    f.cookie,
    ...response.headers.getSetCookie().map((cookie) => cookie.split(";")[0]),
  ].join("; ");
}

describe.skipIf(!available)(
  "OAuth 2.1 PKCE against the real Open Artifacts Host",
  () => {
    let host;
    let f;
    let cleanup;

    beforeAll(async () => {
      host = await startRealHost({ publicOrigin: origin });
      f = await fixture(
        {
          onTestFinished: (fn) => {
            cleanup = fn;
          },
        },
        {
          bindings: {
            BOOTSTRAP_TOKEN: "fixture-init-key",
            LOCAL_CHAT_KEEPALIVE: true,
            TEST_NOW: "",
            QUOTE_URL: "invalid-url",
            OPEN_ARTIFACTS_ORIGIN: host.origin,
          },
          outboundService: async (request) => {
            assert.ok(
              request.url.startsWith(host.origin),
              `unexpected outbound request: ${request.url}`,
            );
            const body =
              request.method === "GET" || request.method === "HEAD"
                ? undefined
                : await request.arrayBuffer();
            const headers = new Headers(request.headers);
            headers.delete("host");
            headers.delete("content-length");
            const forwarded = await fetch(request.url, {
              method: request.method,
              headers,
              redirect: "manual",
              body,
            });
            return new Response(forwarded.body, {
              status: forwarded.status,
              statusText: forwarded.statusText,
              headers: forwarded.headers,
            });
          },
        },
      );
      await f.setup();
    }, 120_000);

    afterAll(async () => {
      await cleanup?.();
      await host?.close();
    });

    test("the real Host OAuth flow authorizes MCP discovery through the Worker", async () => {
      const config = {
        mcpServers: {
          artifacts: {
            displayName: "Open Artifacts",
            url: `${origin}/mcp`,
            auth: "oauth",
            allowedTools: ["Artifact"],
          },
        },
      };
      const saved = await f.send("PUT", "/api/settings/mcp", config);
      assert.equal(saved.status, 200, await saved.clone().text());
      const before = await f.send("GET", "/api/settings/mcp/oauth");
      assert.equal((await before.json()).servers.artifacts.trusted, true);

      const start = await f.send("POST", "/api/settings/mcp/oauth/start", {
        server: "artifacts",
        returnTo: `${origin}/#settings`,
      });
      assert.equal(start.status, 200, await start.clone().text());
      const { authorizationUrl } = await start.json();
      const publicUrl = new URL(authorizationUrl);
      assert.equal(publicUrl.origin, origin);
      assert.equal(publicUrl.pathname, "/oauth/authorize");
      assert.equal(publicUrl.searchParams.get("resource"), `${origin}/mcp`);

      // The browser is signed in to the Host (the portal proxies its sign-in);
      // then it follows the authorization URL to the Host.
      const cookie = await hostLogin(f, host);
      const consent = await f.mf.dispatchFetch(publicUrl.href, {
        headers: { cookie },
        redirect: "manual",
      });
      assert.equal(consent.status, 200);
      assert.match(await consent.text(), /value="approve"/);
      publicUrl.searchParams.set("decision", "approve");
      const authorized = await f.mf.dispatchFetch(origin + "/oauth/authorize", {
        method: "POST",
        headers: {
          cookie,
          origin,
          "content-type": "application/x-www-form-urlencoded",
        },
        body: publicUrl.searchParams.toString(),
        redirect: "manual",
      });
      assert.equal(authorized.status, 303);
      const callback = new URL(authorized.headers.get("location"));
      assert.equal(callback.origin, origin);
      assert.equal(callback.pathname, "/api/settings/mcp/oauth/callback");
      assert.equal(callback.searchParams.get("iss"), origin);

      const completed = await f.send(
        "GET",
        callback.pathname + callback.search,
      );
      assert.equal(completed.status, 302, await completed.clone().text());
      assert.equal(
        new URL(completed.headers.get("location")).searchParams.get(
          "mcp_oauth",
        ),
        "connected",
      );

      const status = await f.send("GET", "/api/settings/mcp/oauth");
      const statusJson = await status.json();
      assert.equal(statusJson.servers.artifacts.authorized, true);
      assert.equal(statusJson.servers.artifacts.reauthRequired, false);

      const discover = await f.send(
        "POST",
        "/api/settings/mcp/discover",
        config,
      );
      assert.equal(discover.status, 200, await discover.clone().text());
      const discovery = await discover.json();
      assert.equal(discovery.artifacts.error, undefined);
      assert.deepEqual(
        discovery.artifacts.tools.map(({ name }) => name),
        ["Artifact"],
      );
    }, 120_000);
  },
);
