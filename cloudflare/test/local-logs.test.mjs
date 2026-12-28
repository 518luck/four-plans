import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { finished } from "node:stream/promises";
import { test, vi } from "vitest";
import {
  captureWorkerLogs,
  openLocalLog,
  writeLog,
} from "../../scripts/localLogs.mjs";
import { upstreamDetails } from "../../shared/upstream.ts";

async function directory(t) {
  const path = await mkdtemp(join(tmpdir(), "four-plans-logs-"));
  t.onTestFinished(() => rm(path, { recursive: true, force: true }));
  return path;
}

test("Wrangler 只保存应用日志，跨分块保留脱敏后的错误正文和原因链", async (t) => {
  const path = await directory(t);
  const stdout = new PassThrough();
  const file = openLocalLog("worker", { path });
  captureWorkerLogs(stdout, file);
  stdout.write("BOOTSTRAP_TOKEN=private-token\n");
  stdout.write('[four-plans:log]{"token":"private-token"}\n');
  globalThis.FOUR_PLANS_LOCAL_LOG = true;
  t.onTestFinished(() => delete globalThis.FOUR_PLANS_LOCAL_LOG);
  const { logger, errorFields } =
    await import("../../shared/logger.ts?worker-file");
  vi.spyOn(console, "log").mockImplementation((line) => {
    const bytes = Buffer.from(line + "\n");
    const split = bytes.indexOf("原") + 1;
    assert.ok(split > 0, "在「原」的第一个 UTF-8 字节之后分块");
    stdout.write(bytes.subarray(0, split));
    stdout.write(bytes.subarray(split));
  });
  const response = new Response(null, {
    status: 429,
    headers: { "x-request-id": "req-test" },
  });
  const message = "原始限流说明\n请在 30 秒后重试";
  logger.error({
    event: "api.request_failed",
    ...upstreamDetails(response, { message, api_key: "private-token" }),
    ...errorFields(
      new Error("请求失败", { cause: new Error("socket closed") }),
    ),
  });
  stdout.end();
  await finished(file);
  const text = await readFile(join(path, "worker.log"), "utf8");
  assert.doesNotMatch(text, /private-token|BOOTSTRAP_TOKEN/);
  const record = JSON.parse(text);
  assert.equal(record.event, "api.request_failed");
  assert.equal(record.cause.message, "socket closed");
  assert.match(record.stack, /请求失败/);
  assert.equal(record.upstreamRequestId, "req-test");
  assert.deepEqual(JSON.parse(record.upstreamBody), {
    message,
    api_key: "[REDACTED]",
  });
});

function entry(index) {
  return { event: "api.test", level: 50, time: 42, index };
}

async function writeRecords(path, options, ...indices) {
  const file = openLocalLog("worker", { path, ...options });
  for (const index of indices) writeLog(file, entry(index));
  file.end();
  await finished(file);
}

async function archives(path) {
  const names = (await readdir(path)).filter((name) =>
    name.endsWith("-worker.log"),
  );
  return Promise.all(names.map((name) => readFile(join(path, name), "utf8")));
}

const recordBytes = Buffer.byteLength(JSON.stringify(entry(1)) + "\n");
for (const limit of [{ maxFiles: 2 }, { maxSize: `${recordBytes * 2}B` }]) {
  test(`超过 ${Object.keys(limit)[0]} 清理最早归档，重启后仍然生效`, async (t) => {
    const path = await directory(t);
    const options = { size: `${recordBytes}B`, ...limit };
    await writeRecords(path, options, 1, 2);
    await writeRecords(path, options, 3, 4);
    const logs = await archives(path);
    assert.deepEqual(logs.map((line) => JSON.parse(line).index).sort(), [3, 4]);
  });
}

test("同日重启继续追加，跨日重启先归档", async (t) => {
  const path = await directory(t);
  const active = join(path, "worker.log");
  await writeRecords(path, {}, 1);
  await writeRecords(path, {}, 2);
  const old = await readFile(active, "utf8");
  assert.equal(old.trim().split("\n").length, 2);
  await utimes(active, 1, 1);
  await writeRecords(path, {}, 3);
  assert.deepEqual(await archives(path), [old]);
  assert.deepEqual(JSON.parse(await readFile(active, "utf8")), entry(3));
});
