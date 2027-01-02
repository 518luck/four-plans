import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
import { test } from "vitest";
import { fixture } from "./fixture.mjs";
import { collectLogs } from "./logging-helper.mjs";

function nextMessage(socket) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("message timeout")), 5000);
    socket.addEventListener(
      "message",
      (event) => {
        clearTimeout(timer);
        resolve(JSON.parse(event.data));
      },
      { once: true },
    );
  });
}

test(
  "DSH WebSocket 流级失败按 endpoint 记录且跳过不支持端点和主动取消",
  { timeout: 15000 },
  async (t) => {
    const { entries, handleStructuredLogs } = collectLogs();
    const f = await fixture(t, { handleStructuredLogs });
    await f.setup();
    const response = await f.send(
      "GET",
      "/api/chat/dsh/api/remote.mux",
      undefined,
      { Upgrade: "websocket", "X-Request-Id": "ws-http-1" },
    );
    assert.equal(response.status, 101);
    const socket = response.webSocket;
    socket.accept();
    entries.length = 0;

    // Unsupported endpoint is invalid input, not a stream failure.
    let next = nextMessage(socket);
    socket.send(
      JSON.stringify({
        type: "open",
        streamId: "unsupported",
        endpoint: "session/prompt",
        payload: { args: {} },
      }),
    );
    const rejected = await next;
    assert.equal(rejected.type, "error");
    await delay(30);
    assert.equal(
      entries.filter((entry) => entry.event === "chat.session_stream_failed")
        .length,
      0,
    );

    // A failing business stream is delivered as an error frame and logged.
    const sessionId = "c".repeat(24);
    next = nextMessage(socket);
    socket.send(
      JSON.stringify({
        type: "open",
        streamId: "failing",
        endpoint: "session/follow",
        payload: { args: { request: { sessionId } } },
      }),
    );
    const failureFrame = await next;
    assert.equal(failureFrame.type, "error");
    const deadline = Date.now() + 3000;
    while (
      Date.now() < deadline &&
      !entries.some((entry) => entry.event === "chat.session_stream_failed")
    )
      await delay(20);
    const failure = entries.find(
      (entry) => entry.event === "chat.session_stream_failed",
    );
    assert.ok(failure, JSON.stringify(entries));
    assert.equal(failure.endpoint, "session/follow");
    assert.equal(failure.sessionId, sessionId);
    assert.equal(failure.httpRequestId, "ws-http-1");
    assert.ok(failure.message);

    // A successful stream that the client cancels stays silent.
    entries.length = 0;
    next = nextMessage(socket);
    socket.send(
      JSON.stringify({
        type: "open",
        streamId: "events",
        endpoint: "$events",
        payload: { args: {} },
      }),
    );
    await next;
    socket.send(JSON.stringify({ type: "cancel", streamId: "events" }));
    await delay(80);
    assert.equal(
      entries.filter((entry) => entry.event === "chat.session_stream_failed")
        .length,
      0,
    );
  },
);
