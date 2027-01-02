import assert from "node:assert/strict";
import { afterAll, beforeAll, describe, test } from "vitest";
import { extractTextContent as contentText } from "@deepseek-ai/dsh-llm/message";
import { connectMcpTools } from "../src/mcpTools.ts";
import { withExtensions } from "../src/agent/extensions.ts";
import { runAgent } from "../src/agent/loop.ts";
import { guardArtifactTools } from "../src/chatArtifacts/agent/guard.ts";
import {
  artifactToolName,
  assistantMessage,
  createRealSlides,
  hasHostSource,
  hostSource,
  initialCover,
  initialCss,
  initialDeck,
  oauthConnect,
  rawMcpCall,
  scriptedModel,
  startRealHost,
  toolCall,
} from "./chat-artifacts-agent-fixture.mjs";

/**
 * Runs against the real, pinned open-artifacts Host in an isolated temporary
 * data directory on a free localhost port. The OAuth flow is real; only the
 * model's choices are scripted. Every test skips when the pinned upstream
 * source is not available (set OPEN_ARTIFACTS_HOST_SOURCE, or run the
 * open-artifacts-host setup script).
 */

const available = await hasHostSource();
if (!available)
  console.warn(
    `chat-artifacts-agent-host skipped: no pinned Host source at ${hostSource()} (set OPEN_ARTIFACTS_HOST_SOURCE)`,
  );

function toolResults(context) {
  return context.messages
    .filter((message) => message.role === "tool")
    .map((message) => {
      const raw = contentText(message.content);
      let json = null;
      try {
        json = JSON.parse(raw);
      } catch {
        // raw is asserted by the truncation/error tests
      }
      return { raw, json };
    });
}

describe.skipIf(!available)(
  "Agent partial rewrite against the real Open Artifacts Host",
  () => {
    let host;
    let token;

    beforeAll(async () => {
      host = await startRealHost();
      token = await oauthConnect(host.origin, host.ownerKey);
    }, 90_000);

    afterAll(async () => {
      await host?.close();
    });

    async function runTurn({ url, prompt, decide }) {
      const config = {
        mcpServers: {
          artifacts: {
            url: `${host.origin}/mcp`,
            headers: { Authorization: `Bearer ${token}` },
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
      return { answer, tools: seen.tools };
    }

    async function userEdit(url, files) {
      const result = await rawMcpCall(host.origin, token, "Artifact", {
        action: "publish",
        url,
        files,
      });
      assert.equal(result.isError, false, result.text.slice(0, 500));
    }

    test("the real /mcp rejects anonymous requests and accepts a valid static bearer header", async () => {
      const challenge = await fetch(`${host.origin}/mcp`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
      });
      assert.equal(challenge.status, 401);
      assert.match(
        challenge.headers.get("www-authenticate") ?? "",
        /resource_metadata=".*\/\.well-known\/oauth-protected-resource\/mcp", scope="artifacts\.read artifacts\.write comments share\.read"/,
      );
      const noToken = await connectMcpTools(
        {
          mcpServers: {
            artifacts: {
              url: `${host.origin}/mcp`,
              allowedTools: ["Artifact"],
            },
          },
        },
        new AbortController().signal,
      );
      assert.deepEqual(noToken.tools, []);
      await noToken.close();

      const withToken = await connectMcpTools(
        {
          mcpServers: {
            artifacts: {
              url: `${host.origin}/mcp`,
              headers: { Authorization: `Bearer ${token}` },
              allowedTools: ["Artifact"],
            },
          },
        },
        new AbortController().signal,
      );
      assert.deepEqual(
        withToken.tools.map(({ name }) => name),
        [artifactToolName],
      );
      await withToken.close();
    });

    test("changing the time writes only the target file and keeps the user's title edit", async () => {
      const { url } = await createRealSlides(
        host.origin,
        token,
        {
          "project/deck.json": initialDeck("季度复盘"),
          "project/slides/cover.html": initialCover("季度复盘", "10:00"),
          "project/deck.css": initialCss,
        },
        "真实 Host 局部改写",
      );
      let step = 0;
      let writtenPaths = null;
      const result = await runTurn({
        url,
        prompt: "把封面时间改成 14:30",
        decide: async (context) => {
          assert.ok(
            context.tools.some(({ name }) => name === artifactToolName),
          );
          if (step === 0) {
            step++;
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "read",
                  url,
                  path: "project/deck.json",
                }),
                toolCall(artifactToolName, {
                  action: "read",
                  url,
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
                reads.find(({ json }) => json?.path === "project/deck.json")
                  .json.content,
              ).title,
              "季度复盘",
            );
            // The person saves a new title on the real Host page (through its
            // native publish path, as a person's save would).
            await userEdit(url, {
              "project/deck.json": initialDeck("用户手改标题"),
            });
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "publish",
                  url,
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
          const done = toolResults(context).at(-1).json;
          writtenPaths = done.written.map(({ path }) => path);
          return assistantMessage(
            "已把封面时间改为 14:30，保留了你修改的标题。",
          );
        },
      });
      assert.equal(
        result.answer.text,
        "已把封面时间改为 14:30，保留了你修改的标题。",
      );
      assert.deepEqual(writtenPaths, ["project/slides/cover.html"]);
      const deck = await rawMcpCall(host.origin, token, "Artifact", {
        action: "read",
        url,
        path: "project/deck.json",
      });
      const cover = await rawMcpCall(host.origin, token, "Artifact", {
        action: "read",
        url,
        path: "project/slides/cover.html",
      });
      const css = await rawMcpCall(host.origin, token, "Artifact", {
        action: "read",
        url,
        path: "project/deck.css",
      });
      assert.equal(JSON.parse(deck.json.content).title, "用户手改标题");
      assert.match(cover.json.content, /14:30/);
      assert.match(cover.json.content, /季度复盘/);
      assert.equal(css.json.content, initialCss);
    });

    test("a stale conflict on another field is re-read, merged and retried", async () => {
      const { url } = await createRealSlides(
        host.origin,
        token,
        {
          "project/deck.json": initialDeck("季度复盘"),
          "project/slides/cover.html": initialCover("季度复盘", "10:00"),
          "project/deck.css": initialCss,
        },
        "真实 Host 冲突合并",
      );
      let step = 0;
      let conflict = null;
      let retried = null;
      const result = await runTurn({
        url,
        prompt: "把封面时间改成 14:30",
        decide: async (context) => {
          if (step === 0) {
            step++;
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "read",
                  url,
                  path: "project/slides/cover.html",
                }),
              ],
              "toolUse",
            );
          }
          if (step === 1) {
            step++;
            const cover = toolResults(context).at(-1).json;
            // The person edits another field of the same file after the read.
            await userEdit(url, {
              "project/slides/cover.html": initialCover(
                "用户手改标题",
                "10:00",
              ),
            });
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "publish",
                  url,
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
            conflict = toolResults(context).at(-1);
            assert.equal(conflict.json.error.code, "conflict");
            assert.match(conflict.json.error.message, /nothing was written/);
            assert.match(conflict.json.error.fix, /if_match/);
            // The real remote MCP endpoint does not add the daemon-only field.
            assert.equal(conflict.json.executionStatus, undefined);
            assert.match(
              conflict.json.current["project/slides/cover.html"].content,
              /用户手改标题/,
            );
            // The write conflict resets the earlier read, so the same read
            // arguments are admitted again for the merge.
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "read",
                  url,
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
                  url,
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
          retried = toolResults(context).at(-1).json;
          return assistantMessage("已合并你的标题修改并更新时间。");
        },
      });
      assert.equal(result.answer.text, "已合并你的标题修改并更新时间。");
      assert.deepEqual(
        retried.written.map(({ path }) => path),
        ["project/slides/cover.html"],
      );
      const final = await rawMcpCall(host.origin, token, "Artifact", {
        action: "read",
        url,
        path: "project/slides/cover.html",
      });
      assert.match(final.json.content, /用户手改标题/);
      assert.match(final.json.content, /14:30/);
      assert.doesNotMatch(final.json.content, /原稿|季度复盘/);
    });

    test("a conflict on the same field is not overwritten automatically", async () => {
      const { url } = await createRealSlides(
        host.origin,
        token,
        {
          "project/deck.json": initialDeck("季度复盘"),
          "project/slides/cover.html": initialCover("季度复盘", "10:00"),
          "project/deck.css": initialCss,
        },
        "真实 Host 同字段冲突",
      );
      let step = 0;
      const result = await runTurn({
        url,
        prompt: "把封面时间改成 14:30",
        decide: async (context) => {
          if (step === 0) {
            step++;
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "read",
                  url,
                  path: "project/slides/cover.html",
                }),
              ],
              "toolUse",
            );
          }
          if (step === 1) {
            step++;
            const cover = toolResults(context).at(-1).json;
            // The person changes the same field to another value.
            await userEdit(url, {
              "project/slides/cover.html": initialCover("季度复盘", "15:00"),
            });
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "publish",
                  url,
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
            assert.match(
              conflict.current["project/slides/cover.html"].content,
              /15:00/,
            );
            // The intended field no longer holds the base value: read once more,
            // then stop instead of writing over the person's change.
            return assistantMessage(
              [
                toolCall(artifactToolName, {
                  action: "read",
                  url,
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
      const final = await rawMcpCall(host.origin, token, "Artifact", {
        action: "read",
        url,
        path: "project/slides/cover.html",
      });
      assert.match(final.json.content, /15:00/);
      assert.doesNotMatch(final.json.content, /14:30/);
    });

    test("real Host results stay valid JSON within the limit and keep error details", async () => {
      const rawCreated = await rawMcpCall(host.origin, token, "Artifact", {
        action: "publish",
        type_url: "open-artifacts://type/slides",
        title: "真实 Host 截断验证",
      });
      assert.equal(rawCreated.isError, false);
      assert.ok(rawCreated.text.length > 16_000);
      assert.ok(rawCreated.json?.url);

      const connection = await connectMcpTools(
        {
          mcpServers: {
            artifacts: {
              url: `${host.origin}/mcp`,
              headers: { Authorization: `Bearer ${token}` },
              allowedTools: ["Artifact"],
            },
          },
        },
        new AbortController().signal,
      );
      const tool = connection.tools[0];
      const created = await tool.execute(
        "c1",
        {
          action: "publish",
          type_url: "open-artifacts://type/slides",
          title: "真实 Host 截断验证 2",
        },
        new AbortController().signal,
        () => {},
      );
      assert.equal(created.isError, false);
      assert.ok(created.content[0].text.length <= 16_000);
      const createdJson = JSON.parse(created.content[0].text);
      assert.match(createdJson.url, /^open-artifacts:\/\/artifact\//);
      assert.match(createdJson.instructions, /truncated/);
      assert.equal(created.details, undefined);

      const failed = await tool.execute(
        "c2",
        { action: "publish", url: rawCreated.json.url },
        new AbortController().signal,
        () => {},
      );
      assert.equal(failed.isError, true);
      assert.ok(failed.content[0].text.length <= 16_000);
      const failure = JSON.parse(failed.content[0].text);
      assert.equal(failure.error.code, "invalid_argument");
      assert.match(failure.error.message, /publish with url needs files/);
      const rawFailed = await rawMcpCall(host.origin, token, "Artifact", {
        action: "publish",
        url: rawCreated.json.url,
      });
      assert.deepEqual(failure.error, rawFailed.json.error);
      await connection.close();
    });

    test("the guarded Artifact tool creates a design and fills a new sheet", async () => {
      const connection = await connectMcpTools(
        {
          mcpServers: {
            artifacts: {
              url: `${host.origin}/mcp`,
              headers: { Authorization: `Bearer ${token}` },
              allowedTools: ["Artifact"],
            },
          },
        },
        new AbortController().signal,
      );
      try {
        const bindings = [];
        const [guarded] = guardArtifactTools(connection.tools, {
          sessionId: "session-a",
          isBound: (artifactId) =>
            bindings.some((item) => item.artifactId === artifactId),
          bind: async (artifact) => {
            bindings.push(artifact);
          },
        });
        const design = await guarded.execute(
          "c1",
          {
            action: "publish",
            type_url: "open-artifacts://type/design",
            title: "真实 Host 设计",
          },
          new AbortController().signal,
          () => {},
        );
        assert.ok(!design.isError, design.content[0].text.slice(0, 500));
        const designJson = JSON.parse(design.content[0].text);
        assert.match(designJson.url, /^open-artifacts:\/\/artifact\/art_/);
        assert.equal(bindings.length, 1);
        assert.equal(bindings[0].artifactId, designJson.url.split("/").at(-1));
        assert.equal(bindings[0].type, "design");
        assert.equal(bindings[0].title, "真实 Host 设计");

        const sheet = await guarded.execute(
          "c2",
          {
            action: "publish",
            type_url: "open-artifacts://type/sheets",
            title: "真实 Host 预算表",
          },
          new AbortController().signal,
          () => {},
        );
        assert.ok(!sheet.isError, sheet.content[0].text.slice(0, 500));
        const sheetUrl = JSON.parse(sheet.content[0].text).url;
        assert.equal(bindings.length, 2);
        assert.equal(bindings[1].type, "sheets");
        const read = await guarded.execute(
          "c3",
          {
            action: "call",
            url: sheetUrl,
            name: "read",
            args: {},
          },
          new AbortController().signal,
          () => {},
        );
        assert.ok(!read.isError, read.content[0].text.slice(0, 500));
        const state = JSON.parse(read.content[0].text);
        assert.equal(typeof state.revision, "number");
        const sheetName = state.sheets?.[0]?.name ?? "Sheet1";
        const update = await guarded.execute(
          "c4",
          {
            action: "call",
            url: sheetUrl,
            name: "update",
            args: {
              payload: {
                kind: "applyEdits",
                base: state.revision,
                edits: [
                  {
                    kind: "writeCells",
                    sheet: sheetName,
                    topLeft: "A1",
                    rows: [
                      ["项目", "金额"],
                      ["场地费", 600],
                    ],
                  },
                ],
              },
            },
          },
          new AbortController().signal,
          () => {},
        );
        assert.ok(!update.isError, update.content[0].text.slice(0, 500));
        const updated = JSON.parse(update.content[0].text);
        assert.ok(updated.revision > state.revision);
      } finally {
        await connection.close();
      }
    });
  },
);
