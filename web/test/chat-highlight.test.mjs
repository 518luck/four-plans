import assert from "node:assert/strict";
import { createElement as h } from "react";
import { render, waitFor } from "@testing-library/react";
import { test } from "vitest";
import ChatMarkdown from "../src/ChatMarkdown.tsx";

function reply(language, code, frame) {
  return h(ChatMarkdown, {
    prose: true,
    text: "```" + language + "\n" + code + "\n```",
    ...frame,
  });
}

test("流式代码完成后才着色，保留原文、空行和滚动容器", async () => {
  const code = 'const title = "<b>原文</b>";\n\nconsole.log(title);';
  const { container, rerender } = render(
    reply("ts", code, {
      streaming: true,
      additions: [{ start: 6, time: 0 }],
    }),
  );
  const pre = container.querySelector("pre");
  assert.equal(pre.textContent, code);
  assert.ok(pre.querySelector(".ai-chat-addition"));
  pre.scrollLeft = 42;

  rerender(reply("ts", code));
  await waitFor(() =>
    assert.equal(container.querySelector(".tok-keyword")?.textContent, "const"),
  );
  assert.equal(container.querySelector("pre"), pre);
  assert.equal(pre.scrollLeft, 42);
  assert.equal(pre.textContent, code);
  assert.equal(pre.querySelector("b, .ai-chat-addition"), null);
});

test("代码围栏识别文件扩展名，切到未知语言后立即显示新原文", async () => {
  const { container, rerender } = render(reply("py", "def day(): pass"));
  await waitFor(() =>
    assert.equal(container.querySelector(".tok-keyword")?.textContent, "def"),
  );
  rerender(reply("unknown-language", "day() < 2"));
  const code = container.querySelector("pre code");
  assert.equal(code.textContent, "day() < 2");
  assert.equal(code.querySelector("span"), null);
});
