import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer as createNetServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import pin from "../../open-artifacts-host.lock.json" with { type: "json" };
export const HOST_COMMIT = pin.commit;

/** The upstream tool name after four-plans' MCP server prefixing. */
export const artifactToolName = "mcp__artifacts__Artifact";

export const artifactToolDefinition = {
  name: "Artifact",
  description:
    "Make, find, read and change Open Artifacts. publish with url and files writes files; if_match protects the files you read.",
  inputSchema: {
    type: "object",
    properties: {
      action: { type: "string" },
      url: { type: "string" },
      type_url: { type: "string" },
      title: { type: "string" },
      path: { type: "string" },
      paths: { type: "array", items: { type: "string" } },
      files: { type: "object", additionalProperties: true },
      if_match: { type: "object", additionalProperties: true },
      check: { type: "boolean" },
    },
  },
  // The real tool sets no readOnlyHint; its read and write actions share it.
  annotations: { title: "Artifact", openWorldHint: false },
};

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

export function newArtifactId() {
  return "art_" + randomBytes(12).toString("hex");
}

/** A small stand-in for one upstream slides artifact on the Host. */
export class FakeArtifact {
  constructor(id = newArtifactId()) {
    this.id = id;
    this.title = "测试作品";
    this.files = new Map();
  }

  get url() {
    return `open-artifacts://artifact/${this.id}`;
  }

  write(path, content) {
    this.files.set(path, content);
  }

  read(path) {
    if (!this.files.has(path)) return null;
    const content = this.files.get(path);
    return {
      path,
      bytes: Buffer.byteLength(content),
      sha256: sha256(content),
      content,
    };
  }

  /**
   * Upstream `Artifact publish` with a url. `if_match` protects the listed
   * paths only; a mismatch writes nothing and returns the current files.
   */
  publish(args, { type = "publish" } = {}) {
    if (args.url !== undefined) {
      if (typeof args.url !== "string" || !args.url.endsWith(this.id))
        return pureError("not_found", "No artifact for this url.");
      const files = args.files;
      if (!files || typeof files !== "object" || Array.isArray(files))
        return pureError(
          "invalid_argument",
          'publish with url needs files: {"rel/path": "text" | null}.',
          "Pass the target files.",
        );
      const expectations = args.if_match;
      const conflicts = [];
      if (expectations !== undefined) {
        if (
          !expectations ||
          typeof expectations !== "object" ||
          Array.isArray(expectations)
        )
          return pureError(
            "invalid_argument",
            'if_match: {"rel/path": sha256 | null | "*"}.',
          );
        for (const [relative, expected] of Object.entries(expectations)) {
          const current = this.files.has(relative)
            ? sha256(this.files.get(relative))
            : null;
          if (expected === "*") continue;
          const wanted =
            expected === null
              ? null
              : typeof expected === "string"
                ? expected.toLowerCase()
                : NaN;
          if (current !== wanted) conflicts.push(relative);
        }
      }
      if (conflicts.length) {
        const current = {};
        for (const relative of conflicts) {
          const file = this.read(relative);
          current[relative] = file ?? {
            path: relative,
            sha256: null,
            note: "It does not exist.",
          };
        }
        return {
          error: {
            code: "conflict",
            message: `${conflicts.length === 1 ? "A file" : `${conflicts.length} files`} changed since you read ${conflicts.length === 1 ? "it" : "them"}: nothing was written.`,
            fix: "Merge your change into the current version in current, then write again with its sha256 as if_match.",
          },
          url: this.url,
          current,
        };
      }
      const written = [];
      for (const [relative, value] of Object.entries(files)) {
        if (value === null) {
          this.files.delete(relative);
          written.push({ path: relative, deleted: true });
        } else if (typeof value === "string") {
          this.files.set(relative, value);
          written.push({
            path: relative,
            bytes: Buffer.byteLength(value),
            sha256: sha256(value),
          });
        } else {
          return pureError(
            "invalid_argument",
            `${relative}: give text, or {content, encoding: "base64"}.`,
          );
        }
      }
      return {
        url: this.url,
        written,
        view_url: `http://127.0.0.1:9/a/${this.id}`,
      };
    }
    return pureError(
      "invalid_argument",
      "publish needs type_url (open-artifacts://type/<id>) to create, or url to write to an artifact.",
      'Call Artifact {action: "quickstart", intent} first; it returns the type_url.',
    );
  }
}

export function pureError(code, message, fix) {
  return { error: { code, message, ...(fix ? { fix } : {}) } };
}

/** The same JSON text shape upstream `toolCallContent` returns. */
export function mcpToolResult(result) {
  const isError =
    !!result?.error &&
    Object.keys(result).filter((key) => key !== "messages").length === 1;
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError,
  };
}

/**
 * An in-process MCP endpoint that speaks the upstream JSON-RPC shapes for the
 * native `Artifact` tool. It is a test fixture, not the upstream Host: the real
 * Host test starts the pinned source instead.
 */
export async function createFakeArtifactServer(options = {}) {
  const artifacts = new Map();
  if (options.artifactId) {
    const artifact = new FakeArtifact(options.artifactId);
    artifacts.set(artifact.id, artifact);
  }
  const calls = [];
  const requests = [];
  const token = options.token;
  const hugeCreate = JSON.stringify(
    {
      instructions: "x".repeat(20_000),
    },
    null,
    2,
  );

  const server = createServer(async (request, response) => {
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length
      ? JSON.parse(Buffer.concat(chunks).toString("utf8"))
      : null;
    requests.push({
      method: request.method,
      url: request.url,
      authorization: request.headers.authorization ?? null,
      body,
    });
    if (request.url !== "/mcp") {
      response.writeHead(404).end();
      return;
    }
    if (token && request.headers.authorization !== `Bearer ${token}`) {
      response.writeHead(401, {
        "content-type": "application/json",
        "www-authenticate": `Bearer resource_metadata="${options.origin ?? "http://127.0.0.1"}/.well-known/oauth-protected-resource/mcp", scope="artifacts.read artifacts.write comments share.read"`,
      });
      response.end(
        JSON.stringify({
          error: "unauthorized",
          error_description:
            "Sign in: this server needs an OAuth access token.",
        }),
      );
      return;
    }
    if (request.method !== "POST") {
      response.writeHead(405).end();
      return;
    }
    const jsonrpc = (result) => {
      response.writeHead(200, { "content-type": "application/json" });
      response.end(JSON.stringify({ jsonrpc: "2.0", id: body.id, result }));
    };
    if (body.method === "initialize") {
      jsonrpc({
        protocolVersion: body.params?.protocolVersion ?? "2025-11-25",
        capabilities: { tools: {} },
        serverInfo: { name: "open-artifacts-fixture", version: "0.0.0-test" },
      });
      return;
    }
    if (body.method === "notifications/initialized") {
      response.writeHead(202).end();
      return;
    }
    if (body.method === "tools/list") {
      jsonrpc({
        tools: [
          artifactToolDefinition,
          ...(options.blockedTools ?? []),
          ...(options.extraTools ?? []),
        ],
      });
      return;
    }
    if (body.method !== "tools/call") {
      response.writeHead(400).end();
      return;
    }
    const { name, arguments: args = {} } = body.params ?? {};
    calls.push({ name, arguments: args });
    if (name !== "Artifact") {
      jsonrpc({
        content: [{ type: "text", text: "No such tool." }],
        isError: true,
      });
      return;
    }
    let result;
    if (args.action === "publish" && args.type_url) {
      const artifact = new FakeArtifact(options.artifactId ?? newArtifactId());
      artifact.title = args.title ?? artifact.title;
      artifacts.set(artifact.id, artifact);
      result = {
        url: artifact.url,
        view_url: `http://127.0.0.1:9/a/${artifact.id}`,
        type_url: args.type_url,
        title: artifact.title,
        instructions: options.hugeCreateResult
          ? "x".repeat(20_000)
          : "Use project/deck.json for the title.",
      };
    } else if (args.action === "read") {
      const artifact = [...artifacts.values()].find(
        (item) => args.url === item.url || args.url?.endsWith(item.id),
      );
      if (!artifact)
        result = pureError("not_found", "No artifact for this url.");
      else if (typeof args.path === "string") {
        const file = artifact.read(args.path);
        result =
          file ??
          pureError("not_found", `No file ${args.path} in this artifact.`);
      } else if (Array.isArray(args.paths)) {
        result = {
          url: artifact.url,
          files: args.paths.map(
            (relative) =>
              artifact.read(relative) ??
              pureError("not_found", `No file ${relative} in this artifact.`),
          ),
        };
      } else {
        result = {
          url: artifact.url,
          title: artifact.title,
          type: "slides",
          role: "owner",
          files: [...artifact.files.keys()].map((file) => {
            const current = artifact.read(file);
            return { path: file, bytes: current.bytes, sha256: current.sha256 };
          }),
        };
      }
    } else if (args.action === "publish") {
      const artifact = [...artifacts.values()].find(
        (item) => args.url === item.url || args.url?.endsWith(item.id),
      );
      result = artifact
        ? artifact.publish(args)
        : pureError("not_found", "No artifact for this url.");
    } else if (args.action === "delete") {
      result = pureError(
        "not_granted",
        "This connection was not allowed to remove artifacts.",
        "Ask the person to delete it on the page.",
      );
    } else if (args.action === "history") {
      result = {
        url: args.url,
        versions: [
          {
            n: 1,
            first: "2026-12-30T00:00:00Z",
            at: "2026-12-30T00:00:00Z",
            author: { kind: "agent", name: "Agent" },
            files: [],
          },
        ],
      };
    } else {
      result = pureError(
        "invalid_argument",
        `No action ${String(args.action)}.`,
        'Artifact {action: "list"} lists artifacts.',
      );
    }
    jsonrpc(mcpToolResult(result));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  return {
    origin,
    url: `${origin}/mcp`,
    artifacts,
    calls,
    requests,
    async close() {
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Minimal scripted model for `runAgent` (copied shape from agent.test.mjs). */
export const modelRoute = {
  id: "script",
  provider: "fixture",
  contextWindow: 200_000,
  maxTokens: 4_000,
};

export const text = (value) => ({ type: "text", text: value });

export const toolCall = (name, args) => ({
  type: "toolCall",
  name,
  arguments: args,
  id: crypto.randomUUID(),
});

export function assistantMessage(content, stopReason = "stop") {
  return {
    role: "assistant",
    api: "openai-completions",
    provider: modelRoute.provider,
    model: modelRoute.id,
    content: typeof content === "string" ? [text(content)] : content.flat(),
    stopReason,
    usage: { input: 0, output: 0, totalTokens: 0, cacheRead: 0, cacheWrite: 0 },
  };
}

/**
 * A model whose next reply is decided by `decide(context, requests)`. The
 * decision function is the test's simulated agent policy; it is not a model.
 */
export function scriptedModel(decide) {
  const requests = [];
  const stream = async function* (_, context) {
    requests.push(context);
    const reply = await decide(context, requests);
    yield { type: "done", reason: reply.stopReason, message: reply };
  };
  return {
    modelRoute,
    stream,
    requests,
    provider: { model: modelRoute, stream },
  };
}

/** All text content of the last tool result in a model request. */
export function lastToolText(context) {
  const last = [...context.messages].reverse().find((m) => m.role === "tool");
  assert.ok(last, "expected a tool result in the model request");
  return toolMessageText(last);
}

export function toolMessageText(message) {
  if (typeof message.content === "string") return message.content;
  return (message.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n");
}

export function toolResultJson(context) {
  return JSON.parse(lastToolText(context));
}

/** A free localhost port for the real Host process. */
export async function freePort() {
  const server = createNetServer();
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address();
  await new Promise((resolve) => server.close(resolve));
  return port;
}

/** The pinned upstream source, when a checkout or env var provides it. */
export function hostSource() {
  const fromEnv = process.env.OPEN_ARTIFACTS_HOST_SOURCE;
  if (fromEnv) return fromEnv;
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.join(here, "../../.cache/open-artifacts-host", HOST_COMMIT);
}

export async function hasHostSource() {
  try {
    await readFile(path.join(hostSource(), "packages/host/src/node/main.ts"));
    return true;
  } catch {
    return false;
  }
}

/**
 * Starts the pinned upstream Host in a temporary data directory on a free port.
 * Only an isolated test data dir is written; no user data or production env.
 */
export async function startRealHost({ publicOrigin } = {}) {
  const source = hostSource();
  const dir = await mkdtemp(path.join(tmpdir(), "four-plans-oa-agent-host-"));
  const dataDir = path.join(dir, "data");
  const homeDir = path.join(dir, "home");
  const port = await freePort();
  const origin = `http://127.0.0.1:${port}`;
  const ownerKey = `agent-test-owner-${randomBytes(24).toString("hex")}`;
  const signing = `agent-test-signing-${randomBytes(24).toString("hex")}`;
  const env = {
    ...process.env,
    HOME: homeDir,
    OA_DATA_DIR: dataDir,
    OA_PORT: String(port),
    OA_BIND: "127.0.0.1",
    OA_APP_ORIGIN: publicOrigin ?? origin,
    OA_CONTENT_ORIGIN: publicOrigin
      ? "https://{id}.content.example.test"
      : `http://{id}.content.localhost:${port}`,
    OA_SIGNING_KEYS: signing,
    OA_OWNER_KEY: ownerKey,
    OA_OWNER_NAME: "AgentTest",
    OA_OWNERS: "agent-test@example.test",
    OA_FRAME_ANCESTORS: publicOrigin ?? origin,
    OA_TRUST_PROXY: "1",
    OA_OAUTH_CLIENTS: JSON.stringify([
      {
        client_id: "four-plans-agent-test",
        client_name: "Four Plans Agent Test",
        redirect_uris: [`${publicOrigin ?? origin}/callback`],
      },
    ]),
  };
  const child = spawn(
    process.execPath,
    [path.join(source, "packages/host/src/node/main.ts"), "serve"],
    { cwd: source, env, stdio: ["ignore", "pipe", "pipe"] },
  );
  let output = "";
  const listening = new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Host did not start:\n${output}`)),
      60_000,
    );
    const onData = (chunk) => {
      output += chunk.toString();
      if (
        output.includes(`listening on ${origin}`) ||
        (publicOrigin && output.includes(`listening on ${publicOrigin}`))
      ) {
        clearTimeout(timer);
        resolve();
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.once("exit", (code, signal) => {
      clearTimeout(timer);
      reject(
        new Error(
          `Host exited early (${code ?? signal}):\n${output.slice(-4000)}`,
        ),
      );
    });
  });
  try {
    await listening;
  } catch (error) {
    child.kill("SIGKILL");
    await rm(dir, { recursive: true, force: true });
    throw error;
  }
  let closed = false;
  const close = async () => {
    if (closed) return;
    closed = true;
    child.removeAllListeners("exit");
    const exited = new Promise((resolve) => child.once("exit", resolve));
    child.kill("SIGTERM");
    await Promise.race([
      exited,
      new Promise((resolve) => setTimeout(resolve, 5_000)),
    ]);
    if (child.exitCode === null) child.kill("SIGKILL");
    await rm(dir, { recursive: true, force: true });
  };
  return {
    origin,
    port,
    dataDir,
    dir,
    ownerKey,
    close,
    output: () => output,
  };
}

const form = (fields) => new URLSearchParams(fields).toString();

/** Signs in with the isolated host's test owner key. */
export async function ownerCookie(origin, ownerKey) {
  const response = await fetch(`${origin}/auth/owner-key`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({ key: ownerKey, return_to: "/" }),
    redirect: "manual",
  });
  assert.equal(response.status, 303);
  const cookies = response.headers.getSetCookie?.() ?? [
    response.headers.get("set-cookie"),
  ];
  return cookies.map((cookie) => cookie.split(";")[0]).join("; ");
}

/**
 * Completes OAuth 2.1 PKCE against the isolated real Host as the test owner,
 * using the pre-registered test client. Returns the bearer token only.
 */
export async function oauthConnect(origin, ownerKey) {
  const cookie = await ownerCookie(origin, ownerKey);
  const clientId = "four-plans-agent-test";
  const redirectUri = `${origin}/callback`;
  const verifier = randomBytes(32).toString("base64url");
  const challenge = createHash("sha256").update(verifier).digest("base64url");
  const params = {
    response_type: "code",
    client_id: clientId,
    redirect_uri: redirectUri,
    code_challenge: challenge,
    code_challenge_method: "S256",
    state: "agent-test",
    resource: `${origin}/mcp`,
    scope: "artifacts.read artifacts.write comments share.read",
  };
  const consent = await fetch(
    `${origin}/oauth/authorize?${new URLSearchParams(params)}`,
    { headers: { cookie }, redirect: "manual" },
  );
  assert.equal(consent.status, 200);
  const approved = await fetch(`${origin}/oauth/authorize`, {
    method: "POST",
    headers: {
      origin,
      cookie,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({ ...params, decision: "approve" }),
    redirect: "manual",
  });
  assert.equal(approved.status, 303);
  const code = new URL(approved.headers.get("location")).searchParams.get(
    "code",
  );
  assert.ok(code);
  const token = await fetch(`${origin}/oauth/token`, {
    method: "POST",
    headers: {
      origin,
      "content-type": "application/x-www-form-urlencoded",
    },
    body: form({
      grant_type: "authorization_code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code,
      code_verifier: verifier,
    }),
  });
  assert.equal(token.status, 200);
  const answer = await token.json();
  assert.ok(answer.access_token);
  return answer.access_token;
}

/** Calls one upstream tool directly, as the site would answer a client. */
export async function rawMcpCall(origin, token, name, args, id = 1) {
  const response = await fetch(`${origin}/mcp`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
      "mcp-protocol-version": "2025-06-18",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: { name, arguments: args },
    }),
  });
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  assert.ok(body.result, JSON.stringify(body));
  const text = body.result.content?.[0]?.text ?? "";
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    // callers that test truncation or raw text inspect `text` themselves
  }
  return { status: response.status, isError: body.result.isError, text, json };
}

/** Creates a slides artifact on the real Host and sets its initial files. */
export async function createRealSlides(
  origin,
  token,
  files,
  title = "测试作品",
) {
  const created = await rawMcpCall(origin, token, "Artifact", {
    action: "publish",
    type_url: "open-artifacts://type/slides",
    title,
  });
  assert.equal(created.isError, false, created.text.slice(0, 500));
  const url = created.json.url;
  const written = await rawMcpCall(origin, token, "Artifact", {
    action: "publish",
    url,
    files,
  });
  assert.equal(written.isError, false, written.text.slice(0, 500));
  assert.ok(written.json?.written, written.text.slice(0, 500));
  return { url, id: url.split("/").at(-1) };
}

export const initialDeck = (title) =>
  JSON.stringify(
    {
      v: 5,
      lists: "css",
      format: { v: 1, shared: ["project/deck.css"] },
      title,
      cover: "cover",
      order: ["cover"],
      sections: {},
      faces: {},
      designSystems: [],
    },
    null,
    2,
  ) + "\n";

export const initialCover = (heading, time) =>
  `<section id="cover"><h2>${heading}</h2><p class="time">${time}</p></section>\n`;

export const initialCss = ":root { --ink: #111; }\n";
