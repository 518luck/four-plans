import { replyThinking, replyToolCalls } from "../../shared/trajectory";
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
  return {
    contextTokens: context.tokens,
    estimated: context.lastUsageIndex === null || context.trailingTokens > 0,
    turn: turnUsage(calls),
  };
}

export function turnUsage(calls: ChatUsage["turn"][]): ChatUsage["turn"] {
  const turn = {
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 0,
  };
  let partial = false;
  for (const call of calls) {
    if (!call?.totalTokens) {
      partial = true;
      continue;
    }
    if (call.partial) partial = true;
    turn.input += call.input;
    turn.output += call.output;
    turn.cacheRead += call.cacheRead;
    turn.cacheWrite += call.cacheWrite;
    turn.totalTokens += call.totalTokens;
  }
  if (!turn.totalTokens) return;
  return partial ? { ...turn, partial: true } : turn;
}

export type ChatMessageRow = AiChatMessage & {
  usage_json: string | null;
  proposal_json: string | null;
  attachments_json: string;
  reply_records_json?: string;
};

export function readChatMessage({
  usage_json,
  proposal_json,
  attachments_json,
  reply_records_json,
  ...message
}: ChatMessageRow): AiChatMessage {
  if (reply_records_json && reply_records_json !== "[]") {
    const run = { records: JSON.parse(reply_records_json) };
    message.thinking = replyThinking(run);
    message.toolCalls = replyToolCalls(run);
  }
  if (attachments_json && attachments_json !== "[]")
    message.attachments = JSON.parse(attachments_json);
  if (usage_json) message.usage = JSON.parse(usage_json);
  if (proposal_json) message.proposal = JSON.parse(proposal_json);
  return message;
}
