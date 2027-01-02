import type {
  ScheduledChat,
  ScheduledChatHistory,
  ScheduledChatInput,
  ScheduledChatNotice,
  ScheduledChatRun,
} from "../../shared/contracts";
import { nextChatRun } from "../../shared/chatSchedule.mjs";
import { featureModel } from "../../shared/modelDefaults.mjs";
import { loadMascotSettings } from "./assistant";
import { randomToken } from "./auth";
import type { AiChatSendResponse } from "../../shared/contracts";
import { bad, HttpError } from "./domain";
import { logger } from "../../shared/logger";
import { ERROR_LOGGED_HEADER, httpErrorFields } from "./http";
import { upstreamDetails } from "./upstream";

type DB = Pick<D1Database, "prepare" | "batch">;
type TaskRow = Pick<
  ScheduledChat,
  "id" | "state" | "nextRunAt" | "lastRunId" | "lastStatus"
> & {
  config: string;
  sessionId: string | null;
};

const tasks = `SELECT t.id, t.config, t.state, t.next_run_at AS nextRunAt,
  t.session_id AS sessionId, r.id AS lastRunId, r.status AS lastStatus
  FROM scheduled_chats t LEFT JOIN scheduled_chat_runs r ON r.rowid = (
    SELECT rowid FROM scheduled_chat_runs WHERE task_id = t.id ORDER BY rowid DESC LIMIT 1
  )`;

export function chatTask({
  config,
  sessionId: _,
  ...row
}: TaskRow): ScheduledChat {
  return { ...JSON.parse(config), ...row };
}

export async function listScheduledChats(db: DB) {
  const { results } = await db
    .prepare(`${tasks} ORDER BY t.rowid DESC`)
    .all<TaskRow>();
  return results.map(chatTask);
}

export async function requireScheduledChat(db: DB, id: string) {
  const row = await db
    .prepare(`${tasks} WHERE t.id = ?`)
    .bind(id)
    .first<TaskRow>();
  if (!row) throw new HttpError(404, "定时任务不存在", "not_found");
  return row;
}

export async function chatRunHistory(
  db: DB,
  taskId: string,
  before: string | null,
): Promise<ScheduledChatHistory> {
  if (
    before !== null &&
    (!/^[1-9]\d*$/.test(before) || !Number.isSafeInteger(Number(before)))
  )
    return bad("运行记录游标无效");
  const size = 10;
  const { results } = await db
    .prepare(
      `SELECT r.id, r.rowid AS position, r.started_at AS startedAt, r.scheduled_at AS scheduledAt,
       r.status, r.model, r.reasoning_effort AS reasoningEffort, r.error,
       m.session_id AS sessionId, m.content AS result
     FROM scheduled_chat_runs r LEFT JOIN ai_chat_messages m ON m.id = r.message_id
     WHERE r.task_id = ? AND r.rowid < ? ORDER BY r.rowid DESC LIMIT ?`,
    )
    .bind(
      taskId,
      before === null ? Number.MAX_SAFE_INTEGER : Number(before),
      size + 1,
    )
    .all<ScheduledChatRun & { position: number }>();
  return {
    runs: results.slice(0, size).map(({ position, ...run }) => run),
    nextBefore: results.length > size ? results[size - 1].position : null,
  };
}

export async function collectChatNotices(db: DB) {
  const { results } = await db
    .prepare(
      `UPDATE scheduled_chat_runs SET notify = 0 WHERE notify = 1
       RETURNING task_id AS taskId, status,
         (SELECT json_extract(config, '$.name') FROM scheduled_chats WHERE id = task_id) AS name,
         substr(COALESCE(error, (SELECT content FROM ai_chat_messages WHERE id = message_id), ''), 1, 80) AS preview`,
    )
    .all<ScheduledChatNotice>();
  return results;
}

export async function scheduledDefault(db: DB) {
  return featureModel(await loadMascotSettings(db), "scheduled");
}

export async function runScheduledChat(
  db: DB,
  task: TaskRow,
  now: Date,
  runs: DurableObjectNamespace,
) {
  const config: ScheduledChatInput = JSON.parse(task.config);
  const { providerId, model } = config.providerId
    ? config
    : await scheduledDefault(db);
  const stamp = now.toISOString();
  const due = task.nextRunAt && task.nextRunAt <= stamp ? task.nextRunAt : null;
  const id = randomToken(16);
  // Claim this occurrence and advance its schedule together, before contacting the model.
  const claim = db
    .prepare(
      `INSERT INTO scheduled_chat_runs (id, task_id, started_at, scheduled_at, status, model, reasoning_effort)
     SELECT ?, id, ?, ?, 'running', ?, ? FROM scheduled_chats
     WHERE id = ? AND config = ? AND state = ? AND next_run_at IS ?
     ON CONFLICT DO NOTHING RETURNING id`,
    )
    .bind(
      id,
      stamp,
      due,
      model,
      config.reasoningEffort ?? null,
      task.id,
      task.config,
      task.state,
      task.nextRunAt,
    );
  const changes = [claim];
  if (due) {
    const next = nextChatRun(config.schedule, now);
    changes.push(
      db
        .prepare(
          `UPDATE scheduled_chats SET state = ?, next_run_at = ? WHERE id = ?
       AND EXISTS (SELECT 1 FROM scheduled_chat_runs WHERE id = ?)`,
        )
        .bind(next ? "active" : "completed", next, task.id, id),
    );
  }
  const [claimed] = await db.batch(changes);
  if (!claimed.results.length) return false;

  const notify = Boolean(due && config.notification !== "off");
  let stage = "request";
  let hostLogged = false;
  try {
    // An empty binding would let chat reuse the previous session's model.
    if (!providerId || !model)
      bad("请在「个人设置 → 模型供应商 → 模型分配」中设置定时聊天模型");
    const response = await runs
      .getByName("user:1")
      .fetch("https://chat.internal/scheduled-send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Request-Id": id,
        },
        body: JSON.stringify({
          scheduledTask: config.name,
          taskId: task.id,
          stage,
          body: {
            requestId: id,
            sessionId: config.newChat
              ? undefined
              : (task.sessionId ?? undefined),
            content: config.prompt,
            providerId,
            model,
            reasoningEffort: config.reasoningEffort,
          },
        }),
      });
    stage = "read_response";
    if (!response.ok) {
      hostLogged = response.headers.get(ERROR_LOGGED_HEADER) === "1";
      const text = await response.text();
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch (cause) {
        throw new HttpError(
          response.status,
          "运行中断，请稍后重试",
          "scheduled_send_failed",
          {
            ...upstreamDetails(response, text),
            reason: "invalid_json",
            cause,
          },
        );
      }
      const error =
        parsed && typeof parsed === "object" && "error" in parsed
          ? (parsed as { error?: unknown }).error
          : undefined;
      const code =
        parsed && typeof parsed === "object" && "code" in parsed
          ? (parsed as { code?: unknown }).code
          : undefined;
      throw new HttpError(
        response.status,
        typeof error === "string" ? error : "运行中断，请稍后重试",
        typeof code === "string" ? code : "invalid",
        {
          ...upstreamDetails(response, text),
          ...(typeof error !== "string" && {
            reason: "invalid_error_response",
          }),
        },
      );
    }
    const text = await response.text();
    let result: AiChatSendResponse;
    try {
      result = JSON.parse(text) as AiChatSendResponse;
    } catch (cause) {
      throw new HttpError(
        502,
        "运行中断，请稍后重试",
        "scheduled_send_failed",
        {
          ...upstreamDetails(response, text),
          reason: "invalid_json",
          cause,
        },
      );
    }
    const { session, assistantMessage } = result;
    stage = "save_result";
    const importantOnly = config.notification === "important";
    await db.batch([
      db
        .prepare(
          `UPDATE scheduled_chats SET session_id = ? WHERE id = ?
          AND EXISTS (SELECT 1 FROM scheduled_chat_runs WHERE id = ? AND status = 'running')`,
        )
        .bind(session.id, task.id, id),
      db
        .prepare(
          `UPDATE scheduled_chat_runs SET status = 'succeeded', message_id = ?,
           notify = ? AND NOT EXISTS (
             SELECT 1 FROM scheduled_chat_runs prev JOIN ai_chat_messages m ON m.id = prev.message_id
             WHERE prev.id = ? AND m.content = ?
           )
         WHERE id = ? AND status = 'running'`,
        )
        .bind(
          assistantMessage.id,
          Number(notify),
          importantOnly ? task.lastRunId : null,
          assistantMessage.content,
          id,
        ),
    ]);
  } catch (cause) {
    // The chat host marks failures it already logged, including model/upstream
    // errors and their task/run context. Only log what the host did not.
    if (!hostLogged)
      logger.error({
        event: "chat.scheduled_run_failed",
        taskId: task.id,
        requestId: id,
        stage,
        ...httpErrorFields(cause),
      });
    const message =
      cause instanceof HttpError ? cause.message : "运行中断，请稍后重试";
    await db
      .prepare(
        `UPDATE scheduled_chat_runs SET status = 'failed', error = ?, notify = ? WHERE id = ? AND status = 'running'`,
      )
      .bind(message, Number(notify), id)
      .run();
  }
  return true;
}

export async function runDueChats(
  db: DB,
  now: Date,
  runs: DurableObjectNamespace,
) {
  // A disconnected manual request must not leave the next occurrence blocked.
  // Keep D1 capacity for tools, diary and reminders. Other due tasks stay queued.
  const [, due] = await db.batch<TaskRow>([
    db
      .prepare(
        `UPDATE scheduled_chat_runs SET status = 'failed', error = '运行中断，请重新运行',
         notify = scheduled_at IS NOT NULL AND EXISTS (
           SELECT 1 FROM scheduled_chats t WHERE t.id = scheduled_chat_runs.task_id
           AND json_extract(t.config, '$.notification') IN ('always', 'important')
         )
       WHERE status = 'running' AND started_at < ?`,
      )
      .bind(new Date(now.getTime() - 5 * 60_000).toISOString()),
    db
      .prepare(
        `${tasks} WHERE t.next_run_at <= ? ORDER BY t.next_run_at, t.rowid LIMIT 2`,
      )
      .bind(now.toISOString()),
  ]);
  await Promise.all(
    due.results.map((task) => runScheduledChat(db, task, now, runs)),
  );
}
