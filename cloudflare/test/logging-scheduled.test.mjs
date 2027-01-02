import assert from "node:assert/strict";
import { test } from "vitest";
import { completion } from "./chat-fixture.mjs";
import { fixture } from "./fixture.mjs";
import { collectLogs } from "./logging-helper.mjs";

const path = "/api/scheduled-tasks";
const template = {
  name: "  早间计划  ",
  prompt: "整理今天的计划",
  providerId: "test",
  model: "gpt-5.4",
  reasoningEffort: "xhigh",
  newChat: false,
  notification: "important",
  schedule: { repeat: "daily", time: "09:15" },
};

async function scheduler(t, answer = () => "今天先写周报。") {
  const { entries, handleStructuredLogs } = collectLogs();
  const f = await fixture(t, {
    unsafeTriggerHandlers: true,
    handleStructuredLogs,
    outboundService: async (request) => {
      const body = await request.json();
      const result = await answer(body);
      return typeof result === "string" ? completion(result, body) : result;
    },
  });
  async function json(method, url, data, status = 200) {
    const response = await f.send(method, url, data);
    assert.equal(response.status, status, await response.clone().text());
    return status === 204 ? undefined : response.json();
  }
  async function setup() {
    await f.setup();
    await json("PUT", "/api/settings/llm-providers", {
      id: template.providerId,
      name: "测试供应商",
      protocol: "openai",
      baseUrl: "https://chat.test/v1",
      apiKey: "test-key",
      defaultModel: "chat-model",
      models: [{ id: template.model }],
    });
  }
  return {
    f,
    json,
    setup,
    entries,
    create: (changes = {}) =>
      json("POST", path, { ...template, ...changes }, 201),
    history: (id) => json("GET", `${path}/${id}/runs`),
    run: (id) => json("POST", `${path}/${id}/run`, {}),
  };
}

test("定时聊天本地模型分配失败记录 chat.scheduled_run_failed，带 taskId/requestId/stage", async (t) => {
  const { setup, json, create, history, entries } = await scheduler(t);
  await setup();
  const settings = "/api/assistant/settings";
  await json("PUT", settings, {
    providerId: template.providerId,
    model: "chat-model",
    featureModels: {
      scheduled: { providerId: template.providerId, model: template.model },
    },
  });
  const task = await create({
    ...template,
    providerId: "",
    model: "",
    reasoningEffort: undefined,
  });
  await json("PUT", settings, {
    providerId: "",
    model: "",
    featureModels: {},
  });
  entries.length = 0;
  await json("POST", `${path}/${task.id}/run`, {});
  const [run] = (await history(task.id)).runs;
  assert.equal(run.status, "failed");
  assert.match(run.error, /模型供应商 → 模型分配/);
  const failures = entries.filter(
    (entry) =>
      entry.event === "chat.scheduled_run_failed" && entry.taskId === task.id,
  );
  assert.equal(failures.length, 1, JSON.stringify(entries));
  const [failure] = failures;
  assert.equal(failure.requestId, run.id);
  assert.equal(failure.stage, "request");
  assert.equal(failure.errorType, "Error");
  assert.equal(failure.errorCode, "invalid");
  assert.match(failure.message, /模型供应商 → 模型分配/);
  assert.equal(
    entries.filter(
      (entry) =>
        entry.taskId === task.id &&
        (entry.event === "api.request_failed" ||
          entry.event === "api.unexpected_error"),
    ).length,
    0,
  );
});

test("定时聊天宿主记录的供应商错误带 taskId/requestId/stage/httpRequestId，且只记录一次", async (t) => {
  const { setup, create, run, history, entries } = await scheduler(
    t,
    () =>
      new Response("provider-secret", {
        status: 400,
        headers: { "x-request-id": "provider-400" },
      }),
  );
  await setup();
  const task = await create();
  entries.length = 0;
  await run(task.id);
  const [failureRun] = (await history(task.id)).runs;
  assert.equal(failureRun.status, "failed");
  const failures = entries.filter((entry) => entry.taskId === task.id);
  assert.equal(failures.length, 1, JSON.stringify(entries));
  const [failure] = failures;
  assert.equal(failure.event, "api.request_failed");
  assert.equal(failure.method, "POST");
  assert.equal(failure.route, "/scheduled-send");
  assert.equal(failure.requestId, failureRun.id);
  assert.equal(failure.httpRequestId, failureRun.id);
  assert.equal(failure.stage, "request");
  assert.equal(failure.upstreamStatus, 400);
  assert.equal(failure.upstreamRequestId, "provider-400");
  assert.match(failure.upstreamBody, /provider-secret/);
  assert.equal(
    entries.filter((entry) => entry.event === "chat.scheduled_run_failed")
      .length,
    0,
  );
});
