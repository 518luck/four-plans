import {
  estimateContent,
  ROLE_OVERHEAD,
} from "@deepseek-ai/dsh-token-meter/estimate";
import { createSystemMessage } from "@deepseek-ai/dsh-llm";
import type { TurnMessage, TurnContext, ImageContent } from "./messages.ts";
import { AgentError, type TextMessage } from "./messages.ts";

export type TransformContext = (
  messages: TurnMessage[],
  signal?: AbortSignal,
) => Promise<TurnMessage[]>;
export type ContextText = { instruction: string; text: string };

// Compare the placeholder by identity. A tool can return the same words as data.
const foldedSkillPage = {
  type: "text",
  text: "已收起较早的技能内容，需要时再用 skill 加载。",
} as const;

export function inputContextCounts(messages: TurnMessage[]) {
  const counts = {
    history: 0,
    toolResults: 0,
    systemChars: 0,
    foldedSkills: 0,
  };
  let inHistory = false;
  for (let i = messages.length - 1; i >= 0; i--) {
    const message = messages[i];
    if (message.role === "system") {
      for (const block of message.content)
        if (block.type === "text") counts.systemChars += block.text.length;
    } else if (inHistory) counts.history++;
    else if (message.role === "user") inHistory = true;
    else if (message.role === "tool") {
      counts.toolResults++;
      if (message.content[0] === foldedSkillPage) counts.foldedSkills++;
    }
  }
  return counts;
}

// Tool pages stay bounded even when the provider gives no context limit.
// This only sizes retrieved content and never triggers history compaction.
export function toolReadLimits(inputBudget: number) {
  const page = Number.isFinite(inputBudget) ? inputBudget / 4 : 3000;
  return { page: Math.floor(page), document: Math.floor(page * 2) };
}

export function messageTokens(text: string) {
  // Reserve one token per Han character in addition to metering the other text.
  const otherText = text.replace(/\p{Script=Han}/gu, "");
  return (
    text.length -
    otherText.length +
    estimateContent([{ type: "text", text: otherText }])
  );
}

// Image bytes are not tokenized as base64 text.
export function imageTokens(images: ImageContent[] = []) {
  return images.length * 1372;
}

export function contextTokens({ messages, tools }: TurnContext, lastUsage = 0) {
  let tokens = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    // Reported usage already includes the tool schemas and the assistant reply.
    if (lastUsage && m.role === "assistant") return lastUsage + tokens;
    tokens +=
      ROLE_OVERHEAD + estimateContent(m.content) + imageTokens(m.images);
  }
  return tokens + (tools.length ? messageTokens(JSON.stringify(tools)) : 0);
}

// Fit the quoted text rather than cutting an escaped JSON string in half.
function fitContext({ instruction, text }: ContextText, budget: number) {
  if (!text || budget <= 0) return "";
  const wrap = (value: string) => instruction + "\n" + JSON.stringify(value);
  const full = wrap(text);
  if (messageTokens(full) <= budget) return full;
  const chars = Array.from(text);
  let low = 0;
  let high = chars.length;
  while (low < high) {
    const size = Math.ceil((low + high) / 2);
    if (messageTokens(wrap(chars.slice(0, size).join(""))) <= budget)
      low = size;
    else high = size - 1;
  }
  return low ? wrap(chars.slice(0, low).join("")) : "";
}

export function chatTextTokens(
  system: string,
  prompt: string,
  history: TextMessage[] = [],
) {
  return (
    messageTokens(system) +
    messageTokens(prompt) +
    64 +
    history.reduce(
      (total, message) => total + messageTokens(message.content),
      0,
    )
  );
}

// Drop whole older exchanges, never the question or a tool call/result pair.
function fitHistory(history: TextMessage[], remaining: number) {
  let start = 0;
  while (remaining < 0 && start < history.length) {
    remaining += messageTokens(history[start++].content);
    while (history[start]?.role === "assistant")
      remaining += messageTokens(history[start++].content);
  }
  return { start, remaining };
}

export function prepareContext(
  baseSystem: string,
  prompts: Set<string>,
  contexts: ContextText[],
  history: TextMessage[],
  room: number,
) {
  // Normalizing or transforming a history may have added text since reservation.
  const initial = fitHistory(history, room);
  history = history.slice(initial.start);
  room = initial.remaining;

  function instructions(remaining: number) {
    const parts = [baseSystem];
    for (const context of contexts) {
      const block = fitContext(context, remaining);
      if (!block) continue;
      parts.push(block);
      remaining -= messageTokens(block);
    }
    const systemWithoutTools = parts.filter(Boolean).join("\n");
    return {
      system: [systemWithoutTools, ...prompts].filter(Boolean).join("\n"),
      systemWithoutTools,
    };
  }

  // The turn keeps the original transcript. Fit optional context again after each tool batch.
  const transformContext: TransformContext = async (messages) => {
    if (messages.at(-1)?.role !== "tool") return messages;
    let remaining = room;
    const priorPages: number[] = [];
    for (
      let i = messages.length - 1;
      i >= 0 && messages[i].role !== "user";
      i--
    ) {
      const message = messages[i];
      if (
        i < messages.length - 1 &&
        message.role === "tool" &&
        (message.toolName === "skill" || message.toolName === "load_skill") &&
        !message.isError &&
        !message.images?.length &&
        message.content.every((block) => block.type === "text")
      )
        priorPages.push(i);
      remaining -=
        messageTokens(JSON.stringify(message.content)) +
        imageTokens(message.images);
    }
    // The turn retains the complete transcript. Only compact earlier skill reads in
    // this request, preserving tool call/result pairs and the newest page.
    let fit = fitHistory(history, remaining);
    if (fit.remaining < 0 && priorPages.length) {
      messages = messages.slice();
      for (const index of priorPages.reverse()) {
        const item = messages[index];
        if (item.role !== "tool") continue;
        const content = [foldedSkillPage];
        const saved =
          messageTokens(JSON.stringify(item.content)) -
          messageTokens(JSON.stringify(content));
        if (saved <= 0) continue;
        messages[index] = { ...item, content };
        remaining += saved;
        fit = fitHistory(history, remaining);
        if (fit.remaining >= 0) break;
      }
    }
    if (fit.remaining < 0)
      throw new AgentError(
        "tool_context_overflow",
        "工具返回的内容超出模型的输入上限，请缩小查询范围或换用更大窗口的模型",
      );
    if (!fit.start && !contexts.length) return messages;
    const first = messages[0];
    if (first.role !== "system") return messages.slice(fit.start);
    return [
      createSystemMessage(instructions(fit.remaining).system),
      ...messages.slice(1 + fit.start),
    ];
  };

  return { history, transformContext, ...instructions(room) };
}
