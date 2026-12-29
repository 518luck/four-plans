import assert from "node:assert/strict";
import { createElement as h } from "react";
import { render } from "@testing-library/react";
import { test, vi } from "vitest";
import { copyChatMessage } from "../src/chatClipboard.ts";
import { ReplyContent } from "../src/ChatToolSummary.tsx";
import { BubbleContent } from "../src/components/ui/bubble.tsx";
import { Message, MessageFooter } from "../src/components/ui/message.tsx";

function renderReply(text, steps) {
  const { getByRole, container } = render(
    h(
      Message,
      null,
      h(
        BubbleContent,
        null,
        h(ReplyContent, { text, streaming: false, ...steps }),
      ),
      h(MessageFooter, null, h("button", null, "复制回复"), "123 tokens"),
    ),
  );
  const button = getByRole("button", { name: "复制回复" });
  return { container, button };
}

test("复制回复保留完整 Markdown 和工具前后的富文本，排除思考与操作栏", async () => {
  const first = "## 计划\n\n**第一段**\n\n";
  const content = first + "第二段 <b>原文</b>\n\n```ts\nrun()\n```\n";
  const { container, button } = renderReply(content, {
    calls: [
      {
        id: "a",
        toolName: "read",
        state: "complete",
        replyOffset: first.length,
      },
    ],
    thoughts: [{ id: "b", text: "思考", afterTools: 0 }],
    renderThought: (step) => h("span", { key: step.id }, step.text),
  });
  const before = container.innerHTML;
  await copyChatMessage({ role: "assistant", content }, button);
  assert.equal(container.innerHTML, before);
  const [item] = await navigator.clipboard.read();
  assert.equal(await (await item.getType("text/plain")).text(), content);
  const html = await (await item.getType("text/html")).text();
  const result = new DOMParser().parseFromString(html, "text/html").body;
  assert.equal(result.querySelector("strong").textContent, "第一段");
  assert.equal(result.querySelector("pre code").textContent.trim(), "run()");
  assert.equal(result.querySelector("button, b"), null);
  assert.equal(
    result.textContent.replace(/\s/g, ""),
    "计划第一段第二段<b>原文</b>run()",
  );
});

test("用户消息和不支持富文本复制的浏览器保留原文", async () => {
  const content = "**不变**\n";
  const write = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue();
  const { button } = renderReply(content);
  await copyChatMessage({ role: "user", content }, button);
  vi.stubGlobal("ClipboardItem", undefined);
  await copyChatMessage({ role: "assistant", content }, button);
  assert.deepEqual(write.mock.calls, [[content], [content]]);
});
