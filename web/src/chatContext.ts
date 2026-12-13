import type { AiChatMessage } from "../../shared/contracts";

export function chatContext(messages: AiChatMessage[], contextWindow?: number) {
  const usage = messages.at(-1)?.usage;
  const tokens = messages.length ? usage?.contextTokens : 0;
  const percent =
    contextWindow && tokens !== undefined
      ? (tokens / contextWindow) * 100
      : undefined;
  const label =
    percent === undefined
      ? "—"
      : percent > 0 && percent < 0.1
        ? "<0.1%"
        : Number(percent.toFixed(1)) + "%";
  return { tokens, percent, label, estimated: !!usage?.estimated };
}
