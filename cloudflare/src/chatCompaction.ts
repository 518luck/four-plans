import { chatTextTokens, messageTokens } from "./agent/context";
import type { HistoryFilter } from "./agent/extensions";
import type { TextMessage } from "./agent/loop";
import type { AiChatTool } from "../../shared/contracts";
import type { ChatModel } from "./chatModel";
import { HttpError } from "./domain";

type HistoryRow = TextMessage & {
  id: string;
  position: number;
  tokens?: number;
};
type Checkpoint = { summary: string; through: string; position: number };
export type ChatContext = {
  history: TextMessage[];
  summary: string;
  checkpoint?: { previous: string; through: string };
};

const historyLimit = 24;
const contextBudget = 12_000;
const recentBudget = 6_000;
const summaryBudget = 1_024;

export function chatInputBudget(model: Pick<ChatModel, "inputTokens">) {
  return Number.isFinite(model.inputTokens) ? model.inputTokens : contextBudget;
}

function fitHistory(rows: HistoryRow[], budget: number) {
  const selected: HistoryRow[] = [];
  for (const row of rows) {
    budget -= row.tokens ?? messageTokens(row.content);
    if (budget < 0) break;
    selected.push(row);
  }
  return selected;
}

async function loadRecentHistory(
  db: Pick<D1Database, "prepare">,
  sessionId: string,
  after: number,
  tokenBudget: number | undefined,
) {
  if (tokenBudget === undefined)
    return (
      await db
        .prepare(
          `SELECT id, rowid AS position, role, content FROM ai_chat_messages
         WHERE session_id = ? AND rowid > ? ORDER BY rowid DESC LIMIT ?`,
        )
        .bind(sessionId, after, historyLimit + 1)
        .all<HistoryRow>()
    ).results;

  // Project token weights first and load text only for the usable suffix and one overflow row.
  const { results } = await db
    .prepare(
      `WITH sizes AS (
         SELECT rowid AS position, 4 + (length(CAST(content AS BLOB)) + 2) / 3 AS tokens
         FROM ai_chat_messages WHERE session_id = ? AND rowid > ?
       ), ranked AS (
         SELECT position, tokens, SUM(tokens) OVER (ORDER BY position DESC) AS total
         FROM sizes
       )
       SELECT message.id, ranked.position, message.role, message.content, ranked.tokens
       FROM ranked JOIN ai_chat_messages AS message ON message.rowid = ranked.position
       WHERE ranked.total - ranked.tokens <= ? ORDER BY ranked.position DESC`,
    )
    .bind(sessionId, after, Math.max(0, tokenBudget))
    .all<HistoryRow>();
  return results;
}

export async function loadChatContext(
  db: Pick<D1Database, "prepare">,
  sessionId: string,
  model: Pick<ChatModel, "inputTokens" | "prepareSummary">,
  tool: AiChatTool,
  fixedTokens: number,
  filterHistory: HistoryFilter,
  signal?: AbortSignal,
): Promise<ChatContext> {
  const checkpoint = await db
    .prepare(
      `SELECT session.context_summary AS summary, session.compacted_through AS through,
        COALESCE(boundary.rowid, 0) AS position
       FROM ai_chat_sessions AS session
       LEFT JOIN ai_chat_messages AS boundary
         ON boundary.session_id = session.id AND boundary.id = session.compacted_through
       WHERE session.id = ? AND session.user_id = 1`,
    )
    .bind(sessionId)
    .first<Checkpoint>();
  if (!checkpoint) return { history: [], summary: "" };

  const knownWindow = Number.isFinite(model.inputTokens);
  const inputBudget = chatInputBudget(model);
  const budget = inputBudget - fixedTokens - messageTokens(checkpoint.summary);
  const recent = await loadRecentHistory(
    db,
    sessionId,
    checkpoint.position,
    knownWindow ? budget : undefined,
  );
  const triggerBudget =
    (knownWindow ? Math.floor(inputBudget * 0.8) : inputBudget) -
    fixedTokens -
    messageTokens(checkpoint.summary);
  if (
    (knownWindow || recent.length <= historyLimit) &&
    recent.reduce(
      (total, message) =>
        total + (message.tokens ?? messageTokens(message.content)),
      0,
    ) <= triggerBudget
  )
    return { history: recent.reverse(), summary: checkpoint.summary };

  const retained = fitHistory(
    recent.slice(0, knownWindow ? 2 : historyLimit / 2),
    Math.min(
      knownWindow ? budget : recentBudget,
      budget,
      inputBudget - fixedTokens - summaryBudget,
    ),
  );
  if (retained.at(-1)?.role === "assistant") retained.pop();
  const fallback = {
    history: fitHistory(
      knownWindow ? recent : recent.slice(0, historyLimit),
      budget,
    ).reverse(),
    summary: checkpoint.summary,
  };
  const summaryModel = await model.prepareSummary(db, tool);
  if (!summaryModel) return fallback;
  const summaryInput = Math.min(inputBudget, summaryModel.inputTokens);
  const tooLarge = () => {
    summaryModel.failed(
      new HttpError(400, "旧摘要和待压缩消息超出压缩输入预算"),
    );
    return fallback;
  };
  const { results: older } = await db
    .prepare(
      `SELECT id, rowid AS position, role, content FROM ai_chat_messages
       WHERE session_id = ? AND rowid > ? AND rowid < ? ORDER BY rowid LIMIT ?`,
    )
    .bind(
      sessionId,
      checkpoint.position,
      retained.at(-1)?.position ?? (recent[0]?.position ?? 0) + 1,
      historyLimit * 2,
    )
    .all<HistoryRow>();
  // Bound catch-up to one model request per message, advancing only through the rows it saw.
  const batchBudget = knownWindow
    ? Math.min(32_000, Math.floor(inputBudget * 0.8))
    : 8_000;
  // JSON string escaping can more than double the size of a turn.
  const header = JSON.stringify({
    previousSummary: checkpoint.summary,
    messages: [],
  });
  let batchSpace = Math.min(
    batchBudget,
    summaryInput - chatTextTokens(summaryModel.system, header),
  );
  const batch: HistoryRow[] = [];
  for (const row of older) {
    batchSpace -= messageTokens(
      JSON.stringify({ role: row.role, content: row.content }),
    );
    if (batchSpace < 0) break;
    batch.push(row);
  }
  if (!knownWindow && batch.length === 0 && older[0]) batch.push(older[0]);
  const last = batch.at(-1);
  if (!last) return older.length ? tooLarge() : fallback;

  // Filter model input only. Advance the checkpoint by the original source rows.
  const input = filterHistory({
    summary: checkpoint.summary,
    history: batch.map(({ role, content }) => ({ role, content })),
  });
  const payload = JSON.stringify({
    previousSummary: input.summary,
    messages: input.history,
  });
  if (chatTextTokens(summaryModel.system, payload) > summaryInput)
    return tooLarge();
  try {
    const summary = input.history.length
      ? (await summaryModel.summarize(payload, summaryBudget, signal)).slice(
          0,
          summaryBudget * 3,
        )
      : input.summary;
    const remaining = knownWindow
      ? recent.filter(({ position }) => position > last.position)
      : retained;
    return {
      history: fitHistory(
        remaining,
        inputBudget - fixedTokens - messageTokens(summary),
      ).reverse(),
      summary,
      checkpoint: { previous: checkpoint.through, through: last.id },
    };
  } catch (error) {
    if (
      !(error instanceof HttpError) ||
      signal?.aborted ||
      error.code === "cancelled"
    )
      throw error;
    // A provider failure keeps the saved checkpoint available for a later attempt.
    return fallback;
  }
}
