import type { ContextUsageEstimate } from "@earendil-works/pi-ai/utils/estimate";
import type {
  AiChatMessage,
  ChatTokenCounts,
  ChatUsage,
} from "../../shared/contracts";

export function chatUsage(
  context: ContextUsageEstimate,
  calls: (ChatTokenCounts | undefined)[],
): ChatUsage {
  const usage: ChatUsage = {
    contextTokens: context.tokens,
    estimated: context.lastUsageIndex === null || context.trailingTokens > 0,
  };
  const reported = calls.filter(
    (call): call is ChatTokenCounts => !!call && call.totalTokens > 0,
  );
  if (!reported.length) return usage;
  const turn = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
  };
  for (const call of reported) {
    turn.input += call.input;
    turn.output += call.output;
    turn.cacheRead += call.cacheRead;
    turn.cacheWrite += call.cacheWrite;
    turn.totalTokens += call.totalTokens;
  }
  usage.turn =
    reported.length === calls.length ? turn : { ...turn, partial: true };
  return usage;
}

export type ChatMessageRow = AiChatMessage & { usage_json: string | null };

export function readChatMessage({
  usage_json,
  ...message
}: ChatMessageRow): AiChatMessage {
  if (usage_json) message.usage = JSON.parse(usage_json);
  return message;
}
