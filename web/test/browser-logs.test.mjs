// @vitest-environment node
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "vitest";
import { isFileLoadingAllowed, resolveConfig } from "vite";
import { errorFields } from "../../shared/logger.ts";
import { upstreamDetails } from "../../shared/upstream.ts";
import { browserLogs } from "../scripts/browserLogs.ts";

test("Vite 拒绝读取本地日志和归档，保留默认的敏感文件限制", async () => {
  const root = resolve(import.meta.dirname, "..");
  const defaults = await resolveConfig({ root, configFile: false }, "serve");
  const config = await resolveConfig({ root }, "serve");
  for (const pattern of defaults.server.fs.deny)
    assert.ok(config.server.fs.deny.includes(pattern), pattern);
  for (const name of ["browser.log", "worker.log", "archive/worker.log.1"]) {
    const file = resolve(root, "../.logs", name);
    assert.equal(isFileLoadingAllowed(config, file), false, name);
  }
  assert.ok(isFileLoadingAllowed(config, resolve(root, "../shared/logger.ts")));
  assert.ok(!config.plugins.some((p) => p.name === "four-plans-browser-logs"));
});

test("开发服务器只保存浏览器应用日志，脱敏后保留原文、请求编号与异常链", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "four-plans-browser-log-"));
  t.onTestFinished(() => rm(directory, { recursive: true, force: true }));
  const plugin = browserLogs(directory);
  const ws = new EventEmitter();
  plugin.configureServer({ ws });
  ws.emit("other", { text: "普通控制台输出" });
  ws.emit("four-plans:log", { token: "private" });
  const record = {
    event: "client.request_failed",
    level: 40,
    time: Date.now(),
    ...upstreamDetails(
      new Response(null, {
        status: 429,
        headers: { "x-request-id": "req-42" },
      }),
      "Too many requests. Retry after 30 seconds. private",
      ["private"],
    ),
    ...errorFields(
      new Error("Request failed", { cause: new Error("socket closed") }),
    ),
  };
  ws.emit("four-plans:log", record);
  ws.emit("four-plans:log", {
    ...record,
    level: 50,
    message: "Bad gateway token=private",
  });
  await plugin.closeServer();
  const raw = await readFile(join(directory, "browser.log"), "utf8");
  assert.doesNotMatch(raw, /private|普通控制台输出/);
  const logs = raw.trimEnd().split("\n").map(JSON.parse);
  assert.deepEqual(logs, [
    record,
    { ...record, level: 50, message: "Bad gateway token=[REDACTED]" },
  ]);
  assert.equal(
    logs[0].upstreamBody,
    "Too many requests. Retry after 30 seconds. [REDACTED]",
  );
  assert.equal(logs[0].upstreamRequestId, "req-42");
  assert.equal(logs[0].cause.message, "socket closed");
});
