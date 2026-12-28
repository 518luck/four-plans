// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  createChatStream,
  createReplyPlayback,
  fadeDuration,
} from "../src/chatStream.ts";

test("a reply opens on the first visible delta and stops updating a dismissed view", () => {
  const stream = createChatStream();
  assert.equal(stream.append(" \n"), false);
  assert.equal(stream.append("  今天"), true);
  const received = [];
  const detach = stream.subscribe((text) => received.push(text));
  assert.equal(stream.append(" 先做\n"), false);
  detach();
  assert.equal(stream.append("一件事。"), false);
  assert.deepEqual(received, ["今天", "今天 先做"]);
  const resume = stream.subscribe((text) => received.push(text));
  assert.equal(received.at(-1), "今天 先做\n一件事。");
  resume();
});

test("large bursts appear progressively and finish promptly at different refresh rates", () => {
  for (const hz of [60, 120]) {
    const playback = createReplyPlayback();
    const text = "逐步完成计划。".repeat(150);
    playback.receive(text, 0);
    let previous = "";
    let updates = 0;
    for (let i = 0; i <= hz / 4; i++) {
      const now = (i * 1000) / hz;
      const { text: current } = playback.advance(now);
      assert.ok(text.startsWith(current) && current.startsWith(previous));
      if (previous !== current) updates++;
      if (now < 100) assert.ok(current.length > 0 && current !== text);
      previous = current;
    }
    assert.ok(updates >= 10);
    assert.equal(previous, text);
  }
});

test("a pause does not skip the next burst or replay an earlier fade", () => {
  const playback = createReplyPlayback();
  playback.receive("好", 0);
  assert.equal(playback.advance(0).text, "好");
  const later = fadeDuration + 2000;
  playback.receive("好，先休息一下。", later);
  const next = playback.advance(later);
  assert.equal(next.text, "好，");
  assert.deepEqual(
    next.additions.map(({ start }) => start),
    [1],
  );
  assert.equal(playback.advance(later + 250).text, "好，先休息一下。");
});

test("playback keeps emoji and combining characters intact between frames", () => {
  const playback = createReplyPlayback();
  const characters = ["先", "👩🏽‍💻", "e\u0301", "🇨🇳", "。"];
  const prefixes = characters.map((_, i) =>
    characters.slice(0, i + 1).join(""),
  );
  playback.receive(characters.join(""), 0);
  const displayed = new Set();
  for (let time = 0; time <= 250; time += 8) {
    displayed.add(playback.advance(time).text);
  }
  assert.deepEqual([...displayed], prefixes);
});

test("immediate display and corrections from the saved reply discard pending animation", () => {
  const playback = createReplyPlayback();
  playback.receive("这是未完成的预览", 0);
  assert.ok(playback.advance(0).additions.length);
  assert.deepEqual(playback.advance(10, true), {
    text: "这是未完成的预览",
    additions: [],
  });
  playback.receive("保存的完整回复", 11);
  assert.deepEqual(playback.advance(12), {
    text: "保存的完整回复",
    additions: [],
  });
});

test("opening and closing a question preview does not interrupt the live reply", () => {
  const stream = createChatStream();
  const reply = [];
  const preview = [];
  const stop = stream.subscribe((text) => reply.push(text));
  stream.append("你好");
  const close = stream.subscribe((text) => preview.push(text));
  stream.append("，");
  close();
  stream.append("今天过得怎么样？");
  stop();
  assert.deepEqual(preview, ["你好", "你好，"]);
  assert.deepEqual(reply, ["", "你好", "你好，", "你好，今天过得怎么样？"]);
});

test("传输中断保留全部已接收正文，包括尚未播放的增量", () => {
  const stream = createChatStream();
  assert.equal(stream.snapshot(), "");
  stream.append(" 读书会执行单\n");
  stream.append("预算 1392 元 ");
  const interrupted = stream.snapshot();
  assert.equal(interrupted, "读书会执行单\n预算 1392 元");
  assert.equal(createChatStream().snapshot(), "");
});
