import type { AiChatMessage } from "../../shared/contracts";

export function copyChatMessage(
  { role, content }: Pick<AiChatMessage, "role" | "content">,
  button: HTMLElement,
) {
  const clipboard = navigator.clipboard;
  if (
    role === "user" ||
    typeof ClipboardItem === "undefined" ||
    !clipboard.write
  )
    return clipboard.writeText(content);

  // Tool calls can split one reply into several rendered Markdown sections.
  const parts = button
    .closest('[data-slot="message"]')
    ?.querySelectorAll('[data-slot="bubble-content"] > .ai-chat-prose');
  if (!parts?.length) return clipboard.writeText(content);

  const html = Array.from(parts, (part) => {
    const copy = part.cloneNode(true) as HTMLElement;
    for (const item of copy.querySelectorAll(
      ".ai-chat-code > div, button, .chat-reply-files",
    ))
      item.remove();
    for (const wrapper of copy.querySelectorAll(
      ".ai-chat-code, div.ai-chat-table, .ai-chat-addition",
    ))
      wrapper.replaceWith(...wrapper.childNodes);
    return copy.innerHTML;
  }).join("");
  return clipboard.write([
    new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([content], { type: "text/plain" }),
    }),
  ]);
}
