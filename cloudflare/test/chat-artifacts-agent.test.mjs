import assert from "node:assert/strict";
import { describe, test } from "vitest";
import { extractTextContent as contentText } from "@deepseek-ai/dsh-llm/message";
import { connectMcpTools } from "../src/mcpTools.ts";
import { withExtensions } from "../src/agent/extensions.ts";
import { runAgent } from "../src/agent/loop.ts";
import { fixture } from "./fixture.mjs";
import { disableChatTitles } from "./chat-fixture.mjs";
import {
  artifactCallProblem,
  artifactIdOfUrl,
  guardArtifactTool,
  guardArtifactTools,
  hostArtifactScope,
  isHostArtifactBound,
} from "../src/chatArtifacts/agent/guard.ts";
import {
  FakeArtifact,
  artifactToolName,
  assistantMessage,
  createFakeArtifactServer,
  initialCover,
  initialCss,
  initialDeck,
  scriptedModel,
  sha256,
  text,
  toolCall,
} from "./chat-artifacts-agent-fixture.mjs";

const ARTIFACT_ID = "art_0123456789abcdef0123";
const ARTIFACT_URL = `open-artifacts://artifact/${ARTIFACT_ID}`;

function scriptedServers({ artifactId = ARTIFACT_ID } = {}) {
  const artifact = new FakeArtifact(artifactId);
  artifact.title = "季度复盘";
  artifact.write("project/deck.json", initialDeck("季度复盘"));
  artifact.write(
    "project/slides/cover.html",
    initialCover("季度复盘", "10:00"),
  );
  artifact.write("project/deck.css", initialCss);
  return artifact;
}

function toolResults(context) {
  return context.messages
    .filter((message) => message.role === "tool")
    .map((message) => {
      const raw = contentText(message.content);
      let json = null;
      try {
        json = JSON.parse(raw);
      } catch {
        // truncation tests inspect raw text
      }
      return { raw, json };
    });
}

async function runTurn({ url, prompt, decide, token }) {
  const config = {
    mcpServers: {
      artifacts: {
        url,
        ...(token ? { headers: { Authorization: `Bearer ${token}` } } : {}),
        allowedTools: ["Artifact"],
      },
    },
  };
  const model = scriptedModel(decide);
  const seen = { tools: [] };
  const answer = await withExtensions(
    [
      async ({ signal }) => {
        const connection = await connectMcpTools(config, signal);
        seen.tools = connection.tools.map((tool) => tool.name);
        return {
          tools: connection.tools,
          toolPrompt: connection.toolPrompt,
          close: connection.close,
        };
      },
    ],
    { prompt, inputBudget: 160_000 },
    async (extensions) => {
      const input = extensions.prepare([]);
      return runAgent({ ...model.provider, ...input });
    },
  );
  return { answer, requests: model.requests, tools: seen.tools };
}

describe("Agent rewrite guard", () => {
  test("parses the Host artifact references and reads the session binding", async () => {
    assert.equal(artifactIdOfUrl(ARTIFACT_URL), ARTIFACT_ID);
    assert.equal(
      artifactIdOfUrl(`open-artifact://artifact/${ARTIFACT_ID}`),
      ARTIFACT_ID,
    );
    assert.equal(artifactIdOfUrl(ARTIFACT_ID), ARTIFACT_ID);
    assert.equal(
      artifactIdOfUrl(`https://artifacts.example/a/${ARTIFACT_ID}#slide-1`),
      ARTIFACT_ID,
    );
    assert.equal(artifactIdOfUrl("https://evil.example/a/art_short"), null);
    assert.equal(artifactIdOfUrl("open-artifacts://type/slides"), null);

    const db = {
      prepare() {
        return {
          bind(artifactId, sessionId) {
            return {
              async first() {
                return artifactId === ARTIFACT_ID && sessionId === "session-a"
                  ? { bound: 1 }
                  : null;
              },
            };
          },
        };
      },
    };
    assert.equal(await isHostArtifactBound(db, "session-a", ARTIFACT_ID), true);
    assert.equal(
      await isHostArtifactBound(db, "session-b", ARTIFACT_ID),
      false,
    );
    assert.equal(await isHostArtifactBound(db, undefined, ARTIFACT_ID), false);
    assert.equal(await isHostArtifactBound(db, "session-a", "art_bad"), false);
  });

  test("refuses other sessions, other actions and writes without an exact if_match", async () => {
    const bound = "art_0123456789abcdef0123";
    const scope = {
      sessionId: "session-a",
      isBound: (id) => id === bound,
    };
    const problem = (args, ownScope = scope) =>
      artifactCallProblem(args, ownScope);
    const publish = {
      action: "publish",
      url: ARTIFACT_URL,
      files: { "project/slides/cover.html": "x" },
      if_match: { "project/slides/cover.html": sha256("old") },
    };

    assert.match(
      await problem(
        { action: "read", url: ARTIFACT_URL },
        { isBound: () => true },
      ),
      /没有会话归属/,
    );
    assert.match(
      await problem(
        { action: "read", url: ARTIFACT_URL },
        { ...scope, isBound: () => false },
      ),
      /没有关联到当前聊天会话/,
    );
    assert.equal(await problem({ action: "read", url: ARTIFACT_URL }), null);
    assert.equal(await problem({ action: "history", url: ARTIFACT_URL }), null);
    assert.equal(await problem(publish), null);

    for (const action of [
      "delete",
      "share",
      "move",
      "import",
      "sync",
      "adopt",
      "call",
      "open",
      "list",
      "quickstart",
    ]) {
      assert.match(
        await problem({ action, url: ARTIFACT_URL }),
        /当前聊天只允许/,
        action,
      );
    }
    assert.match(
      await problem({
        action: "publish",
        url: ARTIFACT_URL,
        files: publish.files,
      }),
      /必须携带 if_match/,
    );
    assert.match(
      await problem({
        ...publish,
        if_match: { "project/deck.json": sha256("old") },
      }),
      /一一对应/,
    );
    assert.match(
      await problem({
        ...publish,
        if_match: {
          "project/slides/cover.html": sha256("old"),
          "project/deck.json": sha256("old"),
        },
      }),
      /一一对应/,
    );
    assert.match(
      await problem({
        ...publish,
        if_match: { "project/slides/cover.html": "*" },
      }),
      /不能用 if_match 的 "\*"/,
    );
    assert.match(
      await problem({
        ...publish,
        if_match: { "project/slides/cover.html": "not-a-sha" },
      }),
      /sha256/,
    );
    assert.match(
      await problem({
        ...publish,
        files: { "project/slides/cover.html": null },
      }),
      /不能通过写入删除文件/,
    );
  });

  test("creates only supported artifact types and allows bounded workbook calls", async () => {
    const scope = {
      sessionId: "session-a",
      isBound: (id) => id === ARTIFACT_ID,
      bind: async () => {},
    };
    const problem = (args, ownScope = scope) =>
      artifactCallProblem(args, ownScope);

    for (const type of ["design", "slides", "sheets"]) {
      assert.equal(
        await problem({
          action: "publish",
          type_url: "open-artifacts://type/" + type,
          title: "读书会材料",
        }),
        null,
        type,
      );
    }
    assert.match(
      await problem({
        action: "publish",
        type_url: "open-artifacts://type/docs",
        title: "文档",
      }),
      /只能新建/,
    );
    assert.match(
      await problem({
        action: "publish",
        type_url: "open-artifacts://type/slides",
        title: "x".repeat(201),
      }),
      /不能超过 200 字/,
    );
    assert.match(
      await problem({
        action: "publish",
        type_url: "open-artifacts://type/slides",
        title: "越权",
        files: { "project/deck.json": "{}" },
      }),
      /只接受 type_url、title 和 open/,
    );
    assert.match(
      await problem(
        {
          action: "publish",
          type_url: "open-artifacts://type/slides",
          title: "无会话绑定",
        },
        { ...scope, bind: undefined },
      ),
      /不能新建作品/,
    );

    assert.equal(
      await problem({
        action: "read",
        type_url: "open-artifacts://type/sheets",
        path: "reference/core.md",
      }),
      null,
    );
    assert.match(
      await problem({
        action: "read",
        type_url: "open-artifacts://type/docs",
        path: "reference/core.md",
      }),
      /只能读取当前会话支持的作品类型说明/,
    );
    assert.match(
      await problem({
        action: "read",
        type_url: "open-artifacts://type/sheets",
        path: "reference/../secret.md",
      }),
      /reference\/ 文件/,
    );

    for (const name of ["read", "update", "batch", "refresh", "check"]) {
      assert.equal(
        await problem({
          action: "call",
          url: ARTIFACT_URL,
          name,
          args: { payload: {} },
        }),
        null,
        name,
      );
    }
    assert.match(
      await problem({
        action: "call",
        url: ARTIFACT_URL,
        name: "export",
        args: {},
      }),
      /只允许表格的 read、update、batch、refresh/,
    );
    assert.match(
      await problem({
        action: "call",
        url: ARTIFACT_URL,
        name: "update",
        args: {},
        library_folder: "fld_x",
      }),
      /call 只接受 url、name 和 args/,
    );
  });

  test("binds a newly created artifact only after the Host succeeds", async () => {
    const bindings = [];
    const calls = [];
    const createdId = "art_created000000000001";
    const tool = {
      name: artifactToolName,
      label: "Artifact",
      description: "Artifact",
      parameters: { type: "object" },
      execute: async (_id, args) => {
        calls.push(args);
        return {
          content: [
            text(
              JSON.stringify({
                url: "open-artifacts://artifact/" + createdId,
                view_url: "http://127.0.0.1:9/a/" + createdId,
                instructions: "use project/canvas.json",
              }),
            ),
          ],
        };
      },
    };
    const [guarded] = guardArtifactTools([tool], {
      sessionId: "session-a",
      isBound: () => false,
      bind: async (artifact) => {
        bindings.push(artifact);
      },
    });
    const created = await guarded.execute(
      "c1",
      {
        action: "publish",
        type_url: "open-artifacts://type/design",
        title: "读书会海报",
      },
      new AbortController().signal,
      () => {},
    );
    assert.equal(created.isError, undefined);
    assert.deepEqual(calls, [
      {
        action: "publish",
        type_url: "open-artifacts://type/design",
        title: "读书会海报",
      },
    ]);
    assert.deepEqual(bindings, [
      { artifactId: createdId, type: "design", title: "读书会海报" },
    ]);

    const failed = guardArtifactTool(
      {
        ...tool,
        execute: async () => ({
          isError: true,
          content: [text("host refused")],
        }),
      },
      {
        sessionId: "session-a",
        isBound: () => false,
        bind: async (artifact) => {
          bindings.push(artifact);
        },
      },
    );
    const refusedCreation = await failed.execute(
      "c2",
      {
        action: "publish",
        type_url: "open-artifacts://type/slides",
        title: "未创建",
      },
      new AbortController().signal,
      () => {},
    );
    assert.equal(refusedCreation.isError, true);
    assert.equal(bindings.length, 1);
  });

  test("keeps pending bindings for a new chat and reads them during the same turn", async () => {
    const pending = [];
    const scope = hostArtifactScope(
      { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
      "session-new",
      { exists: false, pending },
    );
    const created = {
      artifactId: "art_created000000000002",
      type: "sheets",
      title: "预算表",
    };
    assert.equal(await scope.isBound(created.artifactId), false);
    await scope.bind(created);
    assert.deepEqual(pending, [created]);
    assert.equal(await scope.isBound(created.artifactId), true);
  });

  test("blocks a call before it reaches the Host and keeps other MCP tools", async () => {
    let calls = 0;
    const tool = {
      name: artifactToolName,
      label: "Artifact",
      description: "Artifact",
      parameters: { type: "object" },
      execute: async () => {
        calls++;
        return { content: [text("ok")] };
      },
    };
    const other = {
      name: "mcp__other__lookup",
      label: "Lookup",
      description: "Lookup",
      parameters: { type: "object" },
      execute: async () => ({ content: [text("lookup")] }),
    };
    const guarded = guardArtifactTools([tool, other], {
      sessionId: "session-a",
      isBound: (id) => id === ARTIFACT_ID,
    });
    assert.equal(guarded[1], other);
    const blocked = await guarded[0].execute(
      "c1",
      {
        action: "read",
        url: "open-artifacts://artifact/art_99999999999999999999",
      },
      new AbortController().signal,
      () => {},
    );
    assert.equal(blocked.isError, true);
    assert.equal(calls, 0);
    const allowed = await guarded[0].execute(
      "c2",
      { action: "read", url: ARTIFACT_URL },
      new AbortController().signal,
      () => {},
    );
    assert.equal(allowed.isError, undefined);
    assert.equal(calls, 1);
    assert.equal(
      typeof guardArtifactTool(tool, {
        sessionId: "session-a",
        isBound: () => true,
      }).execute,
      "function",
    );
    assert.deepEqual(
      hostArtifactScope(
        { prepare: () => ({ bind: () => ({ first: async () => null }) }) },
        "session-a",
      ).sessionId,
      "session-a",
    );
  });
});

describe("Agent partial rewrite against an upstream-shaped MCP endpoint", () => {
  test("changing the time writes only that file and keeps the user's title edit", async (t) => {
    const artifact = scriptedServers();
    const server = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    server.artifacts.set(artifact.id, artifact);
    t.onTestFinished(() => server.close());
    let step = 0;
    const result = await runTurn({
      url: server.url,
      prompt: "把封面时间改成 14:30",
      decide: async (context) => {
        assert.ok(context.tools.some(({ name }) => name === artifactToolName));
        if (step === 0) {
          step++;
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/deck.json",
              }),
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/slides/cover.html",
              }),
            ],
            "toolUse",
          );
        }
        if (step === 1) {
          step++;
          const reads = toolResults(context);
          const cover = reads.find(
            ({ json }) => json?.path === "project/slides/cover.html",
          ).json;
          assert.equal(
            JSON.parse(
              reads.find(({ json }) => json?.path === "project/deck.json").json
                .content,
            ).title,
            "季度复盘",
          );
          // The user renames the deck on the page after the agent read it.
          artifact.publish({
            url: ARTIFACT_URL,
            files: { "project/deck.json": initialDeck("用户手改的标题") },
          });
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "publish",
                url: ARTIFACT_URL,
                files: {
                  "project/slides/cover.html": cover.content.replace(
                    "10:00",
                    "14:30",
                  ),
                },
                if_match: { "project/slides/cover.html": cover.sha256 },
              }),
            ],
            "toolUse",
          );
        }
        assert.equal(step, 2);
        const done = toolResults(context).at(-1).json;
        assert.deepEqual(
          done.written.map(({ path }) => path),
          ["project/slides/cover.html"],
        );
        return assistantMessage("已把封面时间改为 14:30，保留了你修改的标题。");
      },
    });
    assert.equal(
      result.answer.text,
      "已把封面时间改为 14:30，保留了你修改的标题。",
    );
    assert.equal(
      JSON.parse(artifact.files.get("project/deck.json")).title,
      "用户手改的标题",
    );
    assert.match(artifact.files.get("project/slides/cover.html"), /14:30/);
    assert.match(artifact.files.get("project/slides/cover.html"), /季度复盘/);
    assert.equal(artifact.files.get("project/deck.css"), initialCss);
    const writes = server.calls.filter(
      (call) => call.arguments.action === "publish",
    );
    assert.equal(writes.length, 1);
    assert.deepEqual(Object.keys(writes[0].arguments.files), [
      "project/slides/cover.html",
    ]);
    assert.deepEqual(Object.keys(writes[0].arguments.if_match), [
      "project/slides/cover.html",
    ]);
  });

  test("a stale write to a file the user edited is re-read, merged and retried", async (t) => {
    const artifact = scriptedServers();
    const server = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    server.artifacts.set(artifact.id, artifact);
    t.onTestFinished(() => server.close());
    let step = 0;
    const result = await runTurn({
      url: server.url,
      prompt: "把封面时间改成 14:30",
      decide: async (context) => {
        if (step === 0) {
          step++;
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/slides/cover.html",
              }),
            ],
            "toolUse",
          );
        }
        if (step === 1) {
          step++;
          const cover = toolResults(context).at(-1).json;
          // The user edits another field of the same file after the read.
          artifact.publish({
            url: ARTIFACT_URL,
            files: {
              "project/slides/cover.html": initialCover(
                "用户手改标题",
                "10:00",
              ),
            },
          });
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "publish",
                url: ARTIFACT_URL,
                files: {
                  "project/slides/cover.html": cover.content.replace(
                    "10:00",
                    "14:30",
                  ),
                },
                if_match: { "project/slides/cover.html": cover.sha256 },
              }),
            ],
            "toolUse",
          );
        }
        if (step === 2) {
          step++;
          const conflict = toolResults(context).at(-1);
          assert.equal(conflict.raw.length < 16_000, true);
          assert.equal(conflict.json.error.code, "conflict");
          assert.equal(conflict.json.executionStatus, undefined);
          assert.match(
            conflict.json.current["project/slides/cover.html"].content,
            /用户手改标题/,
          );
          // A write conflict resets the earlier read, so the agent can re-read
          // the same file with the same arguments before merging.
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/slides/cover.html",
              }),
            ],
            "toolUse",
          );
        }
        if (step === 3) {
          step++;
          const latest = toolResults(context).at(-1).json;
          assert.match(latest.content, /用户手改标题/);
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "publish",
                url: ARTIFACT_URL,
                files: {
                  "project/slides/cover.html": latest.content.replace(
                    "10:00",
                    "14:30",
                  ),
                },
                if_match: { "project/slides/cover.html": latest.sha256 },
              }),
            ],
            "toolUse",
          );
        }
        const done = toolResults(context).at(-1).json;
        assert.deepEqual(
          done.written.map(({ path }) => path),
          ["project/slides/cover.html"],
        );
        return assistantMessage("已合并你的标题修改并更新时间。");
      },
    });
    assert.equal(result.answer.text, "已合并你的标题修改并更新时间。");
    const final = artifact.files.get("project/slides/cover.html");
    assert.match(final, /用户手改标题/);
    assert.match(final, /14:30/);
    assert.doesNotMatch(final, /原稿/);
    const writes = server.calls.filter(
      (call) => call.arguments.action === "publish",
    );
    assert.equal(writes.length, 2);
    assert.equal(
      writes[0].arguments.if_match["project/slides/cover.html"],
      sha256(initialCover("季度复盘", "10:00")),
    );
    assert.notEqual(
      writes[1].arguments.if_match["project/slides/cover.html"],
      writes[0].arguments.if_match["project/slides/cover.html"],
    );
  });

  test("a conflict on the same field is not overwritten automatically", async (t) => {
    const artifact = scriptedServers();
    const server = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    server.artifacts.set(artifact.id, artifact);
    t.onTestFinished(() => server.close());
    let step = 0;
    const result = await runTurn({
      url: server.url,
      prompt: "把封面时间改成 14:30",
      decide: async (context) => {
        if (step === 0) {
          step++;
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/slides/cover.html",
              }),
            ],
            "toolUse",
          );
        }
        if (step === 1) {
          step++;
          const cover = toolResults(context).at(-1).json;
          // The user changes the same field to another value after the read.
          artifact.publish({
            url: ARTIFACT_URL,
            files: {
              "project/slides/cover.html": initialCover("季度复盘", "15:00"),
            },
          });
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "publish",
                url: ARTIFACT_URL,
                files: {
                  "project/slides/cover.html": cover.content.replace(
                    "10:00",
                    "14:30",
                  ),
                },
                if_match: { "project/slides/cover.html": cover.sha256 },
              }),
            ],
            "toolUse",
          );
        }
        if (step === 2) {
          step++;
          const conflict = toolResults(context).at(-1).json;
          assert.equal(conflict.error.code, "conflict");
          const current = conflict.current["project/slides/cover.html"].content;
          assert.match(current, /15:00/);
          // The intended field no longer holds the base value: read once more,
          // then stop instead of writing over the person's change.
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/slides/cover.html",
              }),
            ],
            "toolUse",
          );
        }
        const latest = toolResults(context).at(-1).json;
        assert.match(latest.content, /15:00/);
        return assistantMessage(
          "封面时间已经被你手动改成 15:00，我没有覆盖它。请确认要保留 15:00 还是改成 14:30。",
        );
      },
    });
    assert.match(result.answer.text, /没有覆盖/);
    assert.match(result.answer.text, /15:00/);
    assert.match(artifact.files.get("project/slides/cover.html"), /15:00/);
    assert.doesNotMatch(
      artifact.files.get("project/slides/cover.html"),
      /14:30/,
    );
    const writes = server.calls.filter(
      (call) => call.arguments.action === "publish",
    );
    assert.equal(writes.length, 1);
  });
});

describe("Agent integration blockers in the current MCP path", () => {
  test("the upstream Artifact tool is exposed, while a tool marked readOnlyHint:false is dropped", async (t) => {
    const server = await createFakeArtifactServer({
      blockedTools: [
        {
          name: "ReportWrite",
          description: "A tool that declares itself a write.",
          inputSchema: { type: "object" },
          annotations: { readOnlyHint: false },
        },
      ],
      extraTools: [
        {
          name: "ReportRead",
          description: "A read tool.",
          inputSchema: { type: "object" },
          annotations: { readOnlyHint: true },
        },
      ],
    });
    t.onTestFinished(() => server.close());
    const connection = await connectMcpTools(
      {
        mcpServers: {
          artifacts: {
            url: server.url,
            allowedTools: ["Artifact", "ReportWrite", "ReportRead"],
          },
        },
      },
      new AbortController().signal,
    );
    // Artifact has no readOnlyHint; its publish/delete/share actions share the
    // same tool name and are exposed with it.
    assert.deepEqual(connection.tools.map(({ name }) => name).sort(), [
      "mcp__artifacts__Artifact",
      "mcp__artifacts__ReportRead",
    ]);
    await connection.close();
  });

  test("without a bearer token the client does not perform OAuth discovery", async (t) => {
    const server = await createFakeArtifactServer({ token: "expected-token" });
    t.onTestFinished(() => server.close());
    const connection = await connectMcpTools(
      {
        mcpServers: {
          artifacts: { url: server.url, allowedTools: ["Artifact"] },
        },
      },
      new AbortController().signal,
    );
    assert.deepEqual(connection.tools, []);
    assert.equal(server.requests.length, 1);
    assert.equal(server.requests[0].method, "POST");
    assert.equal(server.requests[0].url, "/mcp");
    assert.ok(
      server.requests.every(
        ({ url }) =>
          !url.startsWith("/.well-known") && !url.startsWith("/oauth"),
      ),
    );
    await connection.close();

    const authorized = await connectMcpTools(
      {
        mcpServers: {
          artifacts: {
            url: server.url,
            headers: { Authorization: "Bearer expected-token" },
            allowedTools: ["Artifact"],
          },
        },
      },
      new AbortController().signal,
    );
    assert.deepEqual(
      authorized.tools.map(({ name }) => name),
      ["mcp__artifacts__Artifact"],
    );
    await authorized.close();
  });

  test("large create/read/conflict results stay valid JSON within the size limit", async (t) => {
    const artifact = scriptedServers();
    const server = await createFakeArtifactServer({
      artifactId: "art_aaaaaaaaaaaaaaaaaaaa",
      hugeCreateResult: true,
    });
    t.onTestFinished(() => server.close());
    const connection = await connectMcpTools(
      {
        mcpServers: {
          artifacts: { url: server.url, allowedTools: ["Artifact"] },
        },
      },
      new AbortController().signal,
    );
    const tool = connection.tools[0];
    const execute = (args) =>
      tool.execute("c", args, new AbortController().signal, () => {});

    const created = await execute({
      action: "publish",
      type_url: "open-artifacts://type/slides",
      title: "新作品",
    });
    assert.equal(created.isError, false);
    assert.ok(created.content[0].text.length <= 16_000);
    const createdJson = JSON.parse(created.content[0].text);
    assert.match(createdJson.url, /^open-artifacts:\/\/artifact\//);
    assert.match(createdJson.instructions, /truncated/);

    // A large existing file: the conflict's `current` is cut with the rest.
    const second = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    second.artifacts.set(artifact.id, artifact);
    t.onTestFinished(() => second.close());
    const largeConnection = await connectMcpTools(
      {
        mcpServers: {
          artifacts: { url: second.url, allowedTools: ["Artifact"] },
        },
      },
      new AbortController().signal,
    );
    const largeTool = largeConnection.tools[0];
    const executeLarge = (args) =>
      largeTool.execute("c", args, new AbortController().signal, () => {});
    const cover = initialCover("季度复盘", "10:00") + "x".repeat(18_000);
    artifact.write("project/slides/cover.html", cover);
    const read = await executeLarge({
      action: "read",
      url: ARTIFACT_URL,
      path: "project/slides/cover.html",
    });
    assert.ok(read.content[0].text.length <= 16_000);
    const readJson = JSON.parse(read.content[0].text);
    assert.equal(readJson.path, "project/slides/cover.html");
    assert.match(readJson.sha256, /^[0-9a-f]{64}$/);
    assert.match(readJson.content, /truncated/);
    const conflict = await executeLarge({
      action: "publish",
      url: ARTIFACT_URL,
      files: { "project/slides/cover.html": cover },
      if_match: { "project/slides/cover.html": sha256("stale") },
    });
    assert.equal(conflict.isError, false);
    assert.ok(conflict.content[0].text.length <= 16_000);
    const conflictJson = JSON.parse(conflict.content[0].text);
    assert.equal(conflictJson.error.code, "conflict");
    assert.match(conflictJson.error.fix, /if_match/);
    assert.match(
      conflictJson.current["project/slides/cover.html"].sha256,
      /^[0-9a-f]{64}$/,
    );
    assert.match(
      conflictJson.current["project/slides/cover.html"].content,
      /truncated/,
    );
    assert.equal(conflict.details, undefined);
    await largeConnection.close();
    await connection.close();
  });

  test("an error-only tool result keeps code and fix within the size limit", async (t) => {
    const server = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    t.onTestFinished(() => server.close());
    const connection = await connectMcpTools(
      {
        mcpServers: {
          artifacts: { url: server.url, allowedTools: ["Artifact"] },
        },
      },
      new AbortController().signal,
    );
    const result = await connection.tools[0].execute(
      "c",
      { action: "delete", url: ARTIFACT_URL },
      new AbortController().signal,
      () => {},
    );
    assert.equal(result.isError, true);
    assert.ok(result.content[0].text.length <= 16_000);
    const failure = JSON.parse(result.content[0].text);
    assert.equal(failure.error.code, "not_granted");
    assert.match(failure.error.fix, /Ask the person/);
    assert.equal(server.calls.length, 1);
    await connection.close();
  });

  test("a second identical Artifact read in the same turn is blocked by the duplicate-call guard", async (t) => {
    const artifact = scriptedServers();
    const server = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    server.artifacts.set(artifact.id, artifact);
    t.onTestFinished(() => server.close());
    let step = 0;
    const result = await runTurn({
      url: server.url,
      prompt: "先读封面，再读一次封面",
      decide: async (context) => {
        if (step === 0) {
          step++;
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/slides/cover.html",
              }),
            ],
            "toolUse",
          );
        }
        if (step === 1) {
          step++;
          return assistantMessage(
            [
              toolCall(artifactToolName, {
                action: "read",
                url: ARTIFACT_URL,
                path: "project/slides/cover.html",
              }),
            ],
            "toolUse",
          );
        }
        const blocked = toolResults(context).at(-1).raw;
        assert.match(blocked, /已拦截本轮重复调用/);
        return assistantMessage("重复读取被拦截了。");
      },
    });
    assert.equal(result.answer.text, "重复读取被拦截了。");
    assert.equal(server.calls.length, 1);
  });

  test("session ownership is not in the MCP call, so the guard must restrict it", async (t) => {
    const bound = scriptedServers({ artifactId: ARTIFACT_ID });
    const otherId = "art_99999999999999999999";
    const other = new FakeArtifact(otherId);
    other.write("project/deck.json", initialDeck("另一个会话的作品"));
    const server = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    server.artifacts.set(bound.id, bound);
    server.artifacts.set(other.id, other);
    t.onTestFinished(() => server.close());
    const connection = await connectMcpTools(
      {
        mcpServers: {
          artifacts: { url: server.url, allowedTools: ["Artifact"] },
        },
      },
      new AbortController().signal,
    );
    const raw = connection.tools[0];
    const args = {
      action: "read",
      url: `open-artifacts://artifact/${otherId}`,
      path: "project/deck.json",
    };
    // The unguarded tool can read another chat session's artifact: the MCP
    // token is the person, and the tool arguments carry no session id.
    const unguarded = await raw.execute(
      "c1",
      args,
      new AbortController().signal,
      () => {},
    );
    assert.equal(unguarded.isError, false);
    assert.match(unguarded.content[0].text, /另一个会话的作品/);
    const before = server.calls.length;
    const [guarded] = guardArtifactTools(connection.tools, {
      sessionId: "session-a",
      isBound: (id) => id === bound.id,
    });
    const blocked = await guarded.execute(
      "c2",
      args,
      new AbortController().signal,
      () => {},
    );
    assert.equal(blocked.isError, true);
    assert.match(blocked.content[0].text, /没有关联到当前聊天会话/);
    assert.equal(server.calls.length, before);
    const allowed = await guarded.execute(
      "c3",
      {
        action: "read",
        url: `open-artifacts://artifact/${bound.id}`,
        path: "project/deck.json",
      },
      new AbortController().signal,
      () => {},
    );
    assert.equal(allowed.isError, false);
    assert.match(allowed.content[0].text, /季度复盘/);
    await connection.close();
  });
});

describe("Agent and the existing /api/settings/mcp chat path", () => {
  test("a configured Artifact MCP tool is declared and called through chat send", async (t) => {
    const completion = (deltas, finishReason) => {
      const chunks = deltas.map((delta, index) => {
        const choice = {
          index: 0,
          delta,
          finish_reason: index === deltas.length - 1 ? finishReason : null,
        };
        return `data: ${JSON.stringify({ id: "completion", model: chatModel, choices: [choice] })}\n\n`;
      });
      return new Response(chunks.join("") + "data: [DONE]\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      });
    };
    const artifact = scriptedServers();
    const server = await createFakeArtifactServer({ artifactId: ARTIFACT_ID });
    server.artifacts.set(artifact.id, artifact);
    t.onTestFinished(() => server.close());
    const chatModel = "deepseek-flash";
    const requests = [];
    const f = await fixture(t, {
      outboundService: async (request) => {
        if (new URL(request.url).hostname === "127.0.0.1") {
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
            headers: forwarded.headers,
          });
        }
        const body = await request.json();
        assert.equal(new URL(request.url).hostname, "chat.local.test");
        requests.push(body);
        const last = body.messages.at(-1);
        if (last.role === "tool")
          return completion([{ content: "已读取标题。" }], "stop");
        return completion(
          [
            {
              tool_calls: [
                {
                  index: 0,
                  id: "call_read",
                  type: "function",
                  function: {
                    name: artifactToolName,
                    arguments: JSON.stringify({
                      action: "read",
                      url: ARTIFACT_URL,
                      path: "project/deck.json",
                    }),
                  },
                },
              ],
            },
          ],
          "tool_calls",
        );
      },
    });
    await f.setup();
    await disableChatTitles(f);
    const provider = await f.send("PUT", "/api/settings/llm-providers", {
      id: "fixture",
      name: "测试供应商",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl: "https://chat.local.test",
      defaultModel: chatModel,
    });
    assert.equal(provider.status, 200, await provider.clone().text());
    const sessionId = "a".repeat(24);
    await f.db
      .prepare(
        "INSERT INTO ai_chat_sessions(id,title,provider_id,model,space,user_id,created_at,updated_at) VALUES (?, '作品', 'fixture', ?, 'chat', 1, '2026','2026')",
      )
      .bind(sessionId, chatModel)
      .run();
    await f.db
      .prepare(
        "INSERT INTO ai_chat_host_artifacts(artifact_id,session_id,user_id,type,title,created_at,updated_at) VALUES (?,?,1,'slides','季度复盘','2026','2026')",
      )
      .bind(ARTIFACT_ID, sessionId)
      .run();
    const config = await f.send("PUT", "/api/settings/mcp", {
      mcpServers: {
        artifacts: { url: server.url, allowedTools: ["Artifact"] },
      },
    });
    assert.equal(config.status, 200, await config.clone().text());
    const reply = await f.send("POST", "/api/chat/send", {
      providerId: "fixture",
      model: chatModel,
      includeContext: false,
      sessionId,
      content: "读取标题",
    });
    assert.equal(reply.status, 200, await reply.clone().text());
    const answer = await reply.json();
    assert.ok(JSON.stringify(requests[0].messages).includes(ARTIFACT_URL));
    assert.equal(answer.assistantMessage.content, "已读取标题。");
    assert.deepEqual(
      requests[0].tools.map(({ function: tool }) => tool.name),
      ["mcp__artifacts__Artifact"],
    );
    assert.deepEqual(
      server.calls.map(({ arguments: args }) => ({
        action: args.action,
        path: args.path,
        url: args.url,
      })),
      [{ action: "read", path: "project/deck.json", url: ARTIFACT_URL }],
    );
  });

  test("a new chat can create and bind a design through the Artifact tool", async (t) => {
    const completion = (deltas, finishReason) => {
      const chunks = deltas.map((delta, index) => {
        const choice = {
          index: 0,
          delta,
          finish_reason: index === deltas.length - 1 ? finishReason : null,
        };
        return `data: ${JSON.stringify({ id: "completion", model: chatModel, choices: [choice] })}\n\n`;
      });
      return new Response(chunks.join("") + "data: [DONE]\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      });
    };
    const server = await createFakeArtifactServer();
    t.onTestFinished(() => server.close());
    const chatModel = "deepseek-flash";
    const requests = [];
    const f = await fixture(t, {
      outboundService: async (request) => {
        if (new URL(request.url).hostname === "127.0.0.1") {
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
            headers: forwarded.headers,
          });
        }
        const body = await request.json();
        assert.equal(new URL(request.url).hostname, "chat.local.test");
        requests.push(body);
        const last = body.messages.at(-1);
        if (last.role === "tool")
          return completion([{ content: "已创建《读书会海报》。" }], "stop");
        return completion(
          [
            {
              tool_calls: [
                {
                  index: 0,
                  id: "call_create",
                  type: "function",
                  function: {
                    name: artifactToolName,
                    arguments: JSON.stringify({
                      action: "publish",
                      type_url: "open-artifacts://type/design",
                      title: "读书会海报",
                    }),
                  },
                },
              ],
            },
          ],
          "tool_calls",
        );
      },
    });
    await f.setup();
    await disableChatTitles(f);
    const provider = await f.send("PUT", "/api/settings/llm-providers", {
      id: "fixture",
      name: "测试供应商",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl: "https://chat.local.test",
      defaultModel: chatModel,
    });
    assert.equal(provider.status, 200, await provider.clone().text());
    const config = await f.send("PUT", "/api/settings/mcp", {
      mcpServers: {
        artifacts: { url: server.url, allowedTools: ["Artifact"] },
      },
    });
    assert.equal(config.status, 200, await config.clone().text());

    const reply = await f.send("POST", "/api/chat/send", {
      providerId: "fixture",
      model: chatModel,
      includeContext: false,
      content: "帮我设计一张读书会海报",
    });
    assert.equal(reply.status, 200, await reply.clone().text());
    const answer = await reply.json();
    assert.equal(answer.assistantMessage.content, "已创建《读书会海报》。");
    assert.ok(
      JSON.stringify(requests[0]).includes("open-artifacts://type/design"),
    );
    assert.deepEqual(
      server.calls.map(({ arguments: args }) => args.action),
      ["publish"],
    );
    assert.equal(server.calls[0].arguments.title, "读书会海报");
    const created = [...server.artifacts.values()][0];
    assert.ok(created, "the fake Host created an artifact");
    const row = await f.db
      .prepare(
        "SELECT artifact_id, type, title FROM ai_chat_host_artifacts WHERE session_id=?",
      )
      .bind(answer.session.id)
      .first();
    assert.deepEqual(row, {
      artifact_id: created.id,
      type: "design",
      title: "读书会海报",
    });
  });
  test("the worker provisions a Host MCP token per portal user without user MCP configuration", async (t) => {
    const completion = (deltas, finishReason) => {
      const chunks = deltas.map((delta, index) => {
        const choice = {
          index: 0,
          delta,
          finish_reason: index === deltas.length - 1 ? finishReason : null,
        };
        return `data: ${JSON.stringify({ id: "completion", model: chatModel, choices: [choice] })}\n\n`;
      });
      return new Response(chunks.join("") + "data: [DONE]\n\n", {
        headers: { "Content-Type": "text/event-stream" },
      });
    };
    const artifact = scriptedServers();
    const server = await createFakeArtifactServer({
      artifactId: ARTIFACT_ID,
      token: "user-token",
    });
    server.artifacts.set(artifact.id, artifact);
    t.onTestFinished(() => server.close());
    const chatModel = "deepseek-flash";
    const requests = [];
    const hostCalls = [];
    const ssoSecret = "host-sso-secret-for-test-1234567890abcdef";
    const f = await fixture(t, {
      bindings: {
        OPEN_ARTIFACTS_ORIGIN: server.origin,
        OPEN_ARTIFACTS_PUBLIC_ORIGIN: "http://127.0.0.1:5178",
        OPEN_ARTIFACTS_SSO_SECRET: ssoSecret,
      },
      outboundService: async (request) => {
        const url = new URL(request.url);
        if (url.hostname === "127.0.0.1") {
          if (url.pathname === "/api/open-artifacts.auth.me") {
            hostCalls.push({
              path: url.pathname,
              headers: Object.fromEntries(request.headers),
            });
            return Response.json(
              { principal: { kind: "user", name: "测试空间" } },
              {
                headers: {
                  "set-cookie": "oa_session=host-session; Path=/; HttpOnly",
                },
              },
            );
          }
          if (url.pathname === "/oauth/authorize") {
            hostCalls.push({
              path: url.pathname,
              headers: Object.fromEntries(request.headers),
            });
            const form = new URLSearchParams(await request.text());
            assert.equal(form.get("decision"), "approve");
            assert.equal(form.get("client_id"), "four-plans-portal");
            assert.match(
              request.headers.get("cookie") ?? "",
              /oa_session=host-session/,
            );
            return new Response(null, {
              status: 303,
              headers: {
                location:
                  "http://127.0.0.1:5178/api/open-artifacts/oauth-callback?code=test-code&state=" +
                  form.get("state"),
              },
            });
          }
          if (url.pathname === "/oauth/token") {
            const form = new URLSearchParams(await request.text());
            assert.equal(form.get("client_id"), "four-plans-portal");
            assert.equal(form.get("grant_type"), "authorization_code");
            assert.equal(form.get("code"), "test-code");
            return Response.json({
              access_token: "user-token",
              refresh_token: "user-refresh",
              expires_in: 3600,
              token_type: "Bearer",
              scope: "artifacts.read artifacts.write",
            });
          }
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
            headers: forwarded.headers,
          });
        }
        const body = await request.json();
        assert.equal(new URL(request.url).hostname, "chat.local.test");
        requests.push(body);
        const last = body.messages.at(-1);
        if (last.role === "tool")
          return completion([{ content: "已读取标题。" }], "stop");
        return completion(
          [
            {
              tool_calls: [
                {
                  index: 0,
                  id: "call_read",
                  type: "function",
                  function: {
                    name: artifactToolName,
                    arguments: JSON.stringify({
                      action: "read",
                      url: ARTIFACT_URL,
                      path: "project/deck.json",
                    }),
                  },
                },
              ],
            },
          ],
          "tool_calls",
        );
      },
    });
    await f.setup();
    await disableChatTitles(f);
    const provider = await f.send("PUT", "/api/settings/llm-providers", {
      id: "fixture",
      name: "测试供应商",
      protocol: "openai",
      apiKey: "fixture-key",
      baseUrl: "https://chat.local.test",
      defaultModel: chatModel,
    });
    assert.equal(provider.status, 200, await provider.clone().text());
    const sessionId = "a".repeat(24);
    await f.db
      .prepare(
        "INSERT INTO ai_chat_sessions(id,title,provider_id,model,space,user_id,created_at,updated_at) VALUES (?, '作品', 'fixture', ?, 'chat', 1, '2026','2026')",
      )
      .bind(sessionId, chatModel)
      .run();
    await f.db
      .prepare(
        "INSERT INTO ai_chat_host_artifacts(artifact_id,session_id,user_id,type,title,created_at,updated_at) VALUES (?,?,1,'slides','季度复盘','2026','2026')",
      )
      .bind(ARTIFACT_ID, sessionId)
      .run();
    const reply = await f.send("POST", "/api/chat/send", {
      providerId: "fixture",
      model: chatModel,
      includeContext: false,
      sessionId,
      content: "读取标题",
    });
    assert.equal(reply.status, 200, await reply.clone().text());
    const answer = await reply.json();
    assert.equal(answer.assistantMessage.content, "已读取标题。");
    assert.deepEqual(
      requests[0].tools.map(({ function: tool }) => tool.name),
      ["mcp__artifacts__Artifact"],
    );
    assert.equal(
      server.requests.find((entry) => entry.url === "/mcp")?.authorization,
      "Bearer user-token",
    );
    assert.deepEqual(
      server.calls.map(({ arguments: args }) => args.action),
      ["read"],
    );
    const me = hostCalls.find(
      (call) => call.path === "/api/open-artifacts.auth.me",
    );
    assert.equal(me.headers["x-four-plans-user"], "portal-user-1");
    assert.equal(me.headers["x-four-plans-email"], "user-1@four-plans.local");
    assert.equal(me.headers["x-four-plans-sso"], ssoSecret);
    const authorize = hostCalls.find(
      (call) => call.path === "/oauth/authorize",
    );
    assert.equal(authorize.headers["x-four-plans-user"], "portal-user-1");
    const stored = await f.db
      .prepare(
        "SELECT session_cookie, mcp_tokens FROM open_artifacts_users WHERE user_id = 1",
      )
      .first();
    assert.ok(stored?.session_cookie);
    assert.ok(stored?.mcp_tokens);
    assert.equal(stored.mcp_tokens.includes("user-token"), false);
  });
});
