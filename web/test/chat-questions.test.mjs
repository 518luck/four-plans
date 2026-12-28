// @vitest-environment node
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  activeQuestion,
  chatQuestions,
  questionPreview,
} from "../src/chatQuestions.ts";
import { createChatStream } from "../src/chatStream.ts";

test("the question list follows visible user messages and only includes matching reply text", () => {
  const reply = createChatStream();
  const messages = [
    { id: "intro", role: "assistant", content: "欢迎" },
    { id: "first", role: "user", content: "早上好" },
    { id: "a", role: "assistant", content: "早安", thinking: "不要预览" },
    { id: "second", role: "user", content: "还没有回复" },
    { id: "pending", role: "user", content: "" },
    { id: "b", role: "assistant", content: reply },
  ];
  assert.deepEqual(chatQuestions(messages), [
    { id: "first", question: "早上好", reply: "早安" },
    { id: "second", question: "还没有回复", reply: "" },
    { id: "pending", question: "", reply },
  ]);
});

test("previews fold whitespace and keep at most two paragraphs and 220 characters", () => {
  assert.equal(
    questionPreview("  计划\n 明天\n  \n  先跑步\n\n再阅读"),
    "计划 明天\n先跑步",
  );
  assert.equal(questionPreview(" \t\n "), "");
  assert.equal(questionPreview("好".repeat(220)), "好".repeat(220));
  assert.equal(questionPreview("好".repeat(221)), "好".repeat(217) + "...");
});

test("the nearest visible question wins, falling back to the preceding question in a long reply", () => {
  const rows = [30, 250, 1400].map((top) => ({
    getBoundingClientRect: () => ({ top, bottom: top + 50 }),
  }));
  const current = (top) => activeQuestion(rows, { top, bottom: top + 480 });
  assert.equal(current(0), 0);
  assert.equal(current(65), 0);
  assert.equal(current(120), 1);
  assert.equal(current(250), 1);
  assert.equal(current(510), 1);
  assert.equal(current(1100), 2);
  assert.equal(current(1700), 2);
});
