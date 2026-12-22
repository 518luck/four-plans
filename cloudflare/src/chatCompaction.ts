import {
  DEFAULT_COMPACTION_SETTINGS,
  estimateContextTokens,
  prepareCompaction,
  shouldCompact,
} from "@earendil-works/pi-coding-agent/compaction";
import type { ImageContent } from "@earendil-works/pi-ai";
import type { ChatUsage } from "../../shared/contracts";
import { messageTokens } from "./agent/context";
import type { HistoryFilter } from "./agent/extensions";
import { assistantMessage, type TextMessage } from "./agent/messages";
import type { ChatModel } from "./chatModel";
import { HttpError } from "./domain";
import { runPiSummary } from "./piSummary";

type HistoryRow = TextMessage & {
  id: string;
  position: number;
  model: string;
  usage_json: string | null;
  timestamp: string;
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
  // Pages limit D1 response size only. Pi sees the complete unsummarized transcript.
  const query = db.prepare(
    `SELECT id, rowid AS position, role, model, usage_json, created_at AS timestamp,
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

function piEntries(
  rows: HistoryRow[],
  model: ChatModel,
  { prompt, images }: PendingTurn,
) {
  const entries: Parameters<typeof prepareCompaction>[0] = rows.map(
    ({ id, role, content, timestamp, usage_json, model: previousModel }, i) => {
      const message =
        role === "assistant"
          ? assistantMessage(model.piModel, content)
          : { role, content, timestamp: Date.parse(timestamp) };
      if (
        message.role === "assistant" &&
        previousModel === model.piModel.id &&
        usage_json
      ) {
        const usage: ChatUsage = JSON.parse(usage_json);
        // The turn total also includes independent calls. Only the final context counts.
        if (!usage.estimated) message.usage.totalTokens = usage.contextTokens;
      }
      return {
        type: "message",
        id,
        timestamp,
        parentId: rows[i - 1]?.id ?? null,
        message,
      };
    },
  );
  // The pending user turn can be kept even when overflow requires summarizing all history.
  entries.push({
    type: "message",
    id: "pending",
    parentId: rows.at(-1)?.id ?? null,
    timestamp: new Date().toISOString(),
    message: {
      role: "user",
      content: images.length
        ? [{ type: "text", text: prompt }, ...images]
        : prompt,
      timestamp: Date.now(),
    },
  });
  return entries;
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
  const entries = piEntries(filtered.history, model, pending);
  const usage = estimateContextTokens(
    entries.flatMap((entry) =>
      entry.type === "message" ? [entry.message] : [],
    ),
  );
  // A reported usage already includes instructions and tools. Without it, include
  // their reservation and use the same Chinese text estimate as request fitting.
  const estimated =
    usage.lastUsageIndex === null
      ? filtered.history.reduce(
          (n, row) => n + messageTokens(row.content),
          fixedTokens + messageTokens(filtered.summary),
        )
      : usage.tokens;
  let trigger = "模型报告上下文溢出，应急压缩后重试一次";
  if (!overflow) {
    if (!plan || !shouldCompact(estimated, plan.limit, plan.settings))
      return fallback;
    trigger = `Pi 预计上下文 ${estimated} Token，超过 ${plan.threshold} Token（上限 ${plan.limit}）`;
  }

  const settings = plan?.settings ?? DEFAULT_COMPACTION_SETTINGS;
  let preparation = overflow ? undefined : prepareCompaction(entries, settings);
  let cut = preparation
    ? rows.findIndex((row) => row.id === preparation?.firstKeptEntryId)
    : -1;
  // A single retained message can exceed the entire request after a model switch.
  // Let Pi keep only the pending turn if the retained text would be dropped on send.
  if (
    cut < 0 ||
    history
      .slice(cut)
      .reduce((n, row) => n + messageTokens(row.content), fixedTokens) >
      model.inputTokens
  ) {
    preparation = prepareCompaction(entries, {
      ...settings,
      keepRecentTokens: 0,
    });
    cut = rows.length;
  }
  if (!preparation) return fallback;
  const boundary = rows[cut - 1];
  if (!boundary) return fallback;
  try {
    const summary = await runPiSummary(
      { ...preparation, previousSummary: filtered.summary },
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
    return fallback;
  }
}
