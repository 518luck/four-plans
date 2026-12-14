import type { ChatReply } from "./chatStream";

type ThreadMessage = {
  id: string;
  role: "user" | "assistant";
  content: ChatReply;
};

export function chatQuestions(thread: readonly ThreadMessage[]) {
  return thread.flatMap((message, index) => {
    if (message.role !== "user" || typeof message.content !== "string")
      return [];
    const next = thread[index + 1];
    return [
      {
        id: message.id,
        question: message.content,
        reply: next?.role === "assistant" ? next.content : "",
      },
    ];
  });
}

export function questionPreview(text: string) {
  const excerpt = text
    .trim()
    .split(/\n\s*\n/, 2)
    .map((paragraph) => paragraph.trim().replace(/\s+/g, " "))
    .join("\n");
  return excerpt.length > 220
    ? excerpt.slice(0, 217).trimEnd() + "..."
    : excerpt;
}

// Find the nearest visible question without measuring the entire conversation on scroll.
export function activeQuestion(
  rows: ArrayLike<Pick<Element, "getBoundingClientRect">>,
  viewport: Pick<DOMRect, "top" | "bottom">,
) {
  let low = 0;
  let high = rows.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (rows[mid].getBoundingClientRect().top < viewport.top) low = mid + 1;
    else high = mid;
  }
  if (low === 0) return 0;
  if (low === rows.length) return low - 1;
  const next = rows[low].getBoundingClientRect();
  if (next.top > viewport.bottom) return low - 1;
  const previous = rows[low - 1].getBoundingClientRect();
  return previous.bottom >= viewport.top &&
    viewport.top - previous.top <= next.top - viewport.top
    ? low - 1
    : low;
}
