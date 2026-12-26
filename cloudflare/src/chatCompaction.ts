import type { ImageContent, TextMessage } from "./agent/messages";
import { imageTokens, messageTokens } from "./agent/context";
import { estimateContent } from "@deepseek-ai/dsh-token-meter/estimate";
import type { ChatUsage } from "../../shared/contracts";
import type { HistoryFilter } from "./agent/extensions";
import type { ChatModel } from "./chatModel";
import { HttpError } from "./domain";
import { logger } from "../../shared/logger";
import { httpErrorFields } from "./http";
import { summarizeHistory } from "./chatSummary";

type HistoryRow = TextMessage & {
  id: string;
  position: number;
  model: string;
  usage_json: string | null;
};
type PendingTurn = { prompt: string; images: ImageContent[] };
type Checkpoint = { summary: string; through: string; position: number };
export type ChatContext = {
  history: TextMessage[];
  summary: string;
  checkpoint?: { previous: string; through: string; position: number };
};

async function readHistory(
  db: Pick<D1Database, "prepare">,
  sessionId: string,
  after: number,
) {
  const rows: HistoryRow[] = [];
  // Pages limit D1 response size only. Read through the end before selecting a boundary.
  const query = db.prepare(
    `SELECT id, rowid AS position, role, model, usage_json,
      content || COALESCE(char(10) || CASE WHEN proposal_json->>'$.kind'='board'
        THEN '计划总览操作记录：' ELSE '计划改期记录：' END || proposal_json, '') AS content
     FROM ai_chat_messages WHERE session_id = ? AND rowid > ? ORDER BY rowid LIMIT 128`,
  );
  for (;;) {
    const { results } = await query.bind(sessionId, after).all<HistoryRow>();
    rows.push(...results);
    if (results.length < 128) return rows;
    after = results.at(-1)!.position;
  }
}

// The retention target counts original text only, excluding block framing.
const framing = estimateContent([{ type: "text", text: "" }]);
function textTokens(text: string) {
  return estimateContent([{ type: "text", text }]) - framing;
}

function historyEstimate(
  rows: HistoryRow[],
  modelId: string,
  pending: PendingTurn,
  fixedTokens: number,
  summary: string,
) {
  // Provider usage includes the previous prompt and tools. Only add new content.
  let tail = textTokens(pending.prompt) + imageTokens(pending.images);
  for (let i = rows.length - 1; i >= 0; i--) {
    const row = rows[i];
    if (row.role === "assistant" && row.model === modelId && row.usage_json) {
      const usage: ChatUsage = JSON.parse(row.usage_json);
      if (!usage.estimated && usage.contextTokens)
        return usage.contextTokens + tail;
    }
    tail += messageTokens(row.content);
  }
  return rows.reduce(
    (n, row) => n + messageTokens(row.content),
    fixedTokens + messageTokens(summary),
  );
}

function retainedStart(
  rows: HistoryRow[],
  pending: PendingTurn,
  keepRecentTokens: number,
) {
  let tokens = textTokens(pending.prompt) + imageTokens(pending.images);
  let start = rows.length;
  while (start > 0 && tokens < keepRecentTokens) {
    tokens += textTokens(rows[--start].content);
  }
  // If usage alone triggers compaction there may be no suffix large enough.
  return start || rows.length;
}

export async function loadChatContext(
  db: Pick<D1Database, "prepare">,
  sessionId: string,
  model: ChatModel,
  pending: PendingTurn,
  fixedTokens: number,
  filterHistory: HistoryFilter,
  signal?: AbortSignal,
  overflow?: ChatContext,
): Promise<ChatContext> {
  // Reuse this turn's uncommitted summary if preventive compaction already ran.
  const checkpoint = overflow?.checkpoint
    ? {
        summary: overflow.summary,
        through: overflow.checkpoint.previous,
        position: overflow.checkpoint.position,
      }
    : await db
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

  const rows = await readHistory(db, sessionId, checkpoint.position);
  const history = rows.map(({ role, content }) => ({ role, content }));
  const fallback = { history, summary: checkpoint.summary };
  const { plan } = model;
  if (!rows.length || (!plan && !overflow)) return fallback;

  const filtered = filterHistory({
    history: rows,
    summary: checkpoint.summary,
  });
  const estimated = historyEstimate(
    filtered.history,
    model.modelId,
    pending,
    fixedTokens,
    filtered.summary,
  );
  let trigger = "模型报告上下文溢出，应急压缩后重试一次";
  let keepRecentTokens = 0;
  if (!overflow) {
    if (!plan || estimated <= plan.threshold) return fallback;
    keepRecentTokens = plan.settings.keepRecentTokens;
    trigger = `预计上下文 ${estimated} Token，超过 ${plan.threshold} Token`;
    if (plan.limit !== undefined) trigger += `（上限 ${plan.limit}）`;
  }

  const visible = filtered.history;
  let start = retainedStart(visible, pending, keepRecentTokens);
  if (
    visible
      .slice(start)
      .reduce((n, row) => n + messageTokens(row.content), fixedTokens) >
    model.inputTokens
  )
    start = visible.length;
  // Translate the filtered cutoff back to the original D1 row sequence.
  const cut =
    start === visible.length
      ? rows.length
      : rows.findIndex((row) => row.id === visible[start].id);
  const boundary = rows[cut - 1];
  if (!boundary || !start) return fallback;
  try {
    const summary = await summarizeHistory(
      visible.slice(0, start),
      filtered.summary,
      visible[start]?.role === "assistant",
      model,
      trigger,
      history.length - cut,
      signal,
    );
    return {
      history: history.slice(cut),
      summary,
      checkpoint: {
        previous: checkpoint.through,
        through: boundary.id,
        position: boundary.position,
      },
    };
  } catch (error) {
    if (
      !(error instanceof HttpError) ||
      signal?.aborted ||
      error.code === "cancelled"
    )
      throw error;
    logger.warn({
      event: "chat.summary_failed",
      sessionId,
      ...httpErrorFields(error),
    });
    return fallback;
  }
}
