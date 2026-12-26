import type { AiChatMessage, ChatUsage } from "../../shared/contracts";

export const formatTokens = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 1,
}).format;

export function outputSpeed({ turn, timing }: ChatUsage) {
  if (!timing?.elapsedMs || !turn || turn.partial) return;
  return (turn.output * 1000) / timing.elapsedMs;
}

export function formatDuration(ms: number) {
  if (ms === 0) return "<1 ms";
  return ms < 1000 ? ms + " ms" : (ms / 1000).toFixed(2) + " s";
}

export function formatElapsed(ms: number) {
  if (ms < 1000) return "<1s";
  const seconds = Math.floor(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return (minutes ? minutes + "m" : "") + (seconds % 60) + "s";
}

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
