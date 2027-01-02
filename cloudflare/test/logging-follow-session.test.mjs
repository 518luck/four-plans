import assert from "node:assert/strict";
import { test, vi } from "vitest";

// Loading the chat session graph pulls the Worker-only image codec.
vi.mock("../src/chatSessions/raster.ts", () => ({
  imageCodec: (bytes) => bytes,
}));
vi.mock("../skills/four-plans/SKILL.md", () => ({
  default: "# four-plans skill",
}));
vi.mock("../src/productSkill.ts", () => ({
  productFiles: new Map(),
  productIndexTokens: 0,
  productPackage: () => ({ markdown: "# four-plans", files: [] }),
  productSkill: { name: "four-plans", description: "四格计划使用指南" },
}));

function reply({
  sessionId = "a".repeat(24),
  requestId = "b".repeat(32),
  failure = () => new Error("main failure"),
  save = () => {},
  finish = () => {},
  dispose = async () => {},
  whenIdle = async () => {},
} = {}) {
  const info = {
    id: requestId,
    session: { id: sessionId },
    startedAt: Date.now(),
    state: "running",
    unread: false,
  };
  const plugin = Object.assign(Promise.resolve(), {
    dispose: async () => {
      await dispose();
    },
  });
  const agent = {
    id: "agent-1",
    session: { id: sessionId },
    inbox: { nextStep: [], nextTurn: [] },
    ctx: { plugin: () => plugin, on: () => {} },
    whenIdle,
  };
  const turn = {
    agent,
    finish: () => finish(),
    enqueue: async () => {},
  };
  const plan = {
    prepare: async () => {
      throw new Error("attach failed");
    },
    failure: async (cause) => failure(cause),
  };
  return {
    info,
    accept: () => {},
    partial: () => ({
      content: "",
      hadFiles: false,
      reply: "",
      thinking: "",
      toolCalls: [],
    }),
    turn,
    plan,
    writer: {
      id: requestId,
      sessionId,
      controller: new AbortController(),
      queueWrites: new Set(),
      snapshot: () => null,
    },
  };
}

test("followSession 收尾与回执异常均兜底记录 sessionId/requestId，不阻断 release 和 notify", async () => {
  const entries = [];
  for (const level of ["warn", "error", "log"])
    vi.spyOn(console, level).mockImplementation((entry) => entries.push(entry));
  const { followSession } =
    await import("../src/chatSessions/business.ts?follow-log-capture");
  const sessionId = "a".repeat(24);
  const requestId = "b".repeat(32);
  const httpRequestId = "http-follow-1";

  async function run(overrides) {
    entries.length = 0;
    const released = [];
    const notified = [];
    const first = reply({ sessionId, requestId, ...overrides });
    await followSession(
      first,
      async () => {
        throw new Error("no queued turn");
      },
      {
        save: () => {
          if (overrides?.save) overrides.save();
        },
      },
      false,
      (notice) => {
        if (overrides?.notify) overrides.notify();
        notified.push(notice);
      },
      async () => {
        if (overrides?.release) await overrides.release();
        released.push(true);
      },
      undefined,
      httpRequestId,
    );
    return { entries: [...entries], released, notified };
  }

  // Receipt save failure escapes fail(); the failure is logged once with context.
  {
    const result = await run({
      save: () => {
        throw new Error("receipt save failed");
      },
    });
    const main = result.entries.find(
      (entry) => entry?.event === "api.unexpected_error",
    );
    assert.ok(main, JSON.stringify(result.entries));
    assert.equal(main.sessionId, sessionId);
    assert.equal(main.requestId, requestId);
    assert.equal(main.httpRequestId, httpRequestId);
    const finalize = result.entries.find(
      (entry) => entry?.event === "chat.background_run_failed",
    );
    assert.ok(finalize, JSON.stringify(result.entries));
    assert.equal(finalize.sessionId, sessionId);
    assert.equal(finalize.requestId, requestId);
    assert.equal(finalize.stage, "fail");
    assert.match(finalize.message, /receipt save failed/);
    assert.equal(result.released.length, 1);
    assert.equal(result.notified.length, 0);
  }

  // close() failure after saving still notifies the user state and releases.
  {
    const result = await run({
      finish: () => {
        throw new Error("finish failed");
      },
    });
    const finalize = result.entries.find(
      (entry) => entry?.event === "chat.background_run_failed",
    );
    assert.ok(finalize, JSON.stringify(result.entries));
    assert.equal(finalize.stage, "fail");
    assert.match(finalize.message, /finish failed/);
    assert.equal(result.notified.length, 1);
    assert.equal(result.released.length, 1);
  }

  // Plugin dispose failure is logged and does not skip release or notify.
  {
    const result = await run({
      dispose: async () => {
        throw new Error("dispose failed");
      },
    });
    const finalize = result.entries.find(
      (entry) => entry?.event === "chat.background_run_failed",
    );
    assert.ok(finalize, JSON.stringify(result.entries));
    assert.equal(finalize.stage, "dispose");
    assert.match(finalize.message, /dispose failed/);
    assert.equal(result.notified.length, 1);
    assert.equal(result.released.length, 1);
  }

  // Notification failure and release failure are each logged once.
  {
    const result = await run({
      notify: () => {
        throw new Error("notify failed");
      },
    });
    const finalize = result.entries.find(
      (entry) => entry?.event === "chat.background_run_failed",
    );
    assert.ok(finalize, JSON.stringify(result.entries));
    assert.equal(finalize.stage, "notify");
    assert.match(finalize.message, /notify failed/);
    assert.equal(result.released.length, 1);
  }
  {
    const result = await run({
      release: async () => {
        throw new Error("release failed");
      },
    });
    const finalize = result.entries.find(
      (entry) => entry?.event === "chat.background_run_failed",
    );
    assert.ok(finalize, JSON.stringify(result.entries));
    assert.equal(finalize.stage, "release");
    assert.match(finalize.message, /release failed/);
    assert.equal(result.notified.length, 1);
  }
});
