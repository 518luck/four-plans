import { loadSpeechBinding, saveSpeechBinding, synthesizeSpeech } from "./speech";
import { listMascotDiary, loadMascotDiary } from "./mascotDiary";
import {
  createPersonalDiary,
  diaryDate,
  listPersonalDiaryPage,
  loadPersonalDiary,
  saveMascotDiaryNote,
  savePersonalDiary,
} from "./diaryNotes";
import { reminderAt } from "../../shared/planConversation.mjs";
import { AI_CHAT_SKILL_FILE_MAX_BYTES } from "../../shared/contracts";
import type {
  AiChatStreamEvent,
  Board,
  Task,
  RecurringPlan,
  DailyQuote,
  ReminderSettings,
  RecurringRecord,
  RecurringHistory,
  RecurringDayStatus,
} from "../../shared/contracts";
import {
  HttpError,
  bad,
  text,
  integer,
  boolean,
  parseDate,
  beijingDate,
  addDays,
  periods,
  taskFromRow,
  goalFromRow,
  validateTask,
  validateGoal,
  statistics,
  dayDetail,
  projectTask,
  type Row,
} from "./domain";
import {
  randomToken,
  hash,
  equal,
  passwordHash,
  verifyPassword,
  credentials,
  validatePasswordInput,
  input,
  readBoundedJson,
  cookieToken,
  sessionCookie,
} from "./auth";
import { loadAccountUser, saveAccountProfile } from "./accountProfile";
import { generateRecurringTasks } from "./recurringTasks";
import { exportQuitState, quitRoute } from "./quit";
import { sendDueQuitFollowups } from "./quitCoach";
import {
  deleteLlmProvider,
  fetchAiModels,
  loadLlmProviders,
  resolveLlmConnection,
  saveLlmProvider,
  testLlmProvider,
  toPublicLlmProvider,
} from "./llm";
import {
  loadAdviceSettings,
  requestAdviceWithBinding,
  saveAdviceSettings,
} from "./quitAdvice";
import {
  loadMascotSettings,
  saveMascotSettings,
} from "./assistant";
import { generateSmallTalk } from "./mascotSmallTalk";
import { loadMascotConversation } from "./mascotConversation";
import { mcpConfigMaxBytes } from "../../shared/mcpConfig.mjs";
import { loadMcpConfig, saveMcpConfig } from "./mcpConfig";
import { listAiChatRoles, saveAiChatRole } from "./aiChatRoles";
import { createAiChatSkill, importAiChatSkill, listAiChatSkills } from "./aiChatSkills";
import {
  cancelAiChatSend,
  deleteAiChatSession,
  getAiChatSession,
  listAiChatSessions,
  sendAiChatMessage,
  updateAiChatSession,
} from "./aiChat";
export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
  BOOTSTRAP_TOKEN?: string;
  TEST_NOW?: string;
  QUOTE_URL?: string;
}
type DB = Pick<D1Database, "prepare" | "batch">;
const goalSelect = `SELECT p.*,(SELECT COUNT(*) FROM tasks WHERE recurring_id=p.id AND deleted_at IS NULL) AS generated,(SELECT COUNT(*) FROM tasks WHERE recurring_id=p.id AND deleted_at IS NULL AND done=1) AS completed,(SELECT COUNT(*) FROM tasks WHERE recurring_id=p.id AND deleted_at IS NULL AND done=0 AND scheduled_date < ?) AS missed FROM recurring_plans p WHERE p.user_id=1`;
const defaultQuotes = [
  "每天向前一点，也是一种坚持。",
  "把今天能做的一步，认真做好。",
  "不必一次走很远，今天开始就很好。",
  "允许自己慢一点，也记得继续前行。",
  "每一次小小的完成，都在积累力量。",
];
function json(data: unknown, status = 200): Response {
  return Response.json(data, { status });
}
function apiError(error: unknown): HttpError {
  if (error instanceof HttpError) return error;
  console.error(
    "API failed",
    error instanceof Error ? error.message : "unknown",
  );
  return new HttpError(500, "暂时无法保存，请稍后重试", "internal");
}

function streamAiChatSend(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
  sessionToken: string,
  requestSignal: AbortSignal,
): Promise<Response> {
  const disconnect = new AbortController();
  const signal = AbortSignal.any([requestSignal, disconnect.signal]);
  const encoder = new TextEncoder();
  return new Promise((resolve, reject) => {
    let output: ReadableStreamDefaultController<Uint8Array> | undefined;
    function emit(event: AiChatStreamEvent) {
      if (disconnect.signal.aborted) return;
      // Keep normal HTTP errors until the first event commits the response.
      if (!output) {
        const stream = new ReadableStream<Uint8Array>({
          start(controller) {
            output = controller;
          },
          cancel() {
            disconnect.abort();
          },
        });
        resolve(
          new Response(stream, {
            headers: { "Content-Type": "application/x-ndjson; charset=utf-8" },
          }),
        );
      }
      output!.enqueue(encoder.encode(JSON.stringify(event) + "\n"));
    }

    void sendAiChatMessage(db, body, now, sessionToken, signal, (text) =>
      emit({ type: "delta", text }),
    )
      .then((result) => emit({ type: "done", result }))
      .catch((cause) => {
        if (!output) return reject(cause);
        const { status, message: error, code } = apiError(cause);
        emit({ type: "error", status, error, code });
      })
      .finally(() => {
        if (!disconnect.signal.aborted) output?.close();
      });
  });
}
function conflict(): never {
  throw new HttpError(409, "计划已在其他窗口更新，请刷新后重试", "conflict");
}

async function generateFeishuSign(
  timestamp: number,
  secret: string,
): Promise<string> {
  const enc = new TextEncoder();
  const stringToSign = `${timestamp}\n${secret}`;
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(stringToSign),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, enc.encode(""));
  const binary = String.fromCharCode(...new Uint8Array(signature));
  return btoa(binary);
}

async function sendFeishuNotification(
  webhookUrl: string,
  secret: string,
  title: string,
  text: string,
): Promise<void> {
  const payload: Record<string, unknown> = {
    msg_type: "post",
    content: {
      post: {
        zh_cn: {
          title,
          content: [[{ tag: "text", text }]],
        },
      },
    },
  };
  if (secret) {
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = await generateFeishuSign(timestamp, secret);
    payload.timestamp = String(timestamp);
    payload.sign = sign;
  }
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new HttpError(
      400,
      `飞书服务响应错误 (HTTP ${res.status}): ${errText}`,
      "webhook_failed",
    );
  }
  const resData = (await res.json().catch(() => ({}))) as {
    code?: number;
    StatusCode?: number;
    msg?: string;
  };
  if (resData.code !== undefined && resData.code !== 0) {
    throw new HttpError(
      400,
      `飞书推送失败 (${resData.code}): ${resData.msg || ""}`,
      "webhook_failed",
    );
  }
  if (resData.StatusCode !== undefined && resData.StatusCode !== 0) {
    throw new HttpError(
      400,
      `飞书推送失败 (${resData.StatusCode}): ${resData.msg || ""}`,
      "webhook_failed",
    );
  }
}

async function loadReminderSettings(db: DB): Promise<ReminderSettings> {
  const rows = (
    await db
      .prepare(
        "SELECT key, value FROM settings WHERE key IN ('reminder_enabled', 'feishu_webhook_url', 'feishu_webhook_secret', 'default_reminder_advance', 'quit_followup_enabled')",
      )
      .all<Row>()
  ).results;
  const settings: ReminderSettings = {
    enabled: false,
    webhookUrl: "",
    webhookSecret: "",
    defaultAdvance: 0,
    quitFollowupEnabled: false,
  };
  for (const row of rows) {
    const k = String(row.key),
      v = String(row.value);
    if (k === "reminder_enabled") settings.enabled = v === "true";
    if (k === "quit_followup_enabled") settings.quitFollowupEnabled = v === "true";
    if (k === "feishu_webhook_url") settings.webhookUrl = v;
    if (k === "feishu_webhook_secret") settings.webhookSecret = v;
    if (k === "default_reminder_advance")
      settings.defaultAdvance = Number(v) || 0;
  }
  return settings;
}

async function saveReminderSettings(
  db: DB,
  settings: ReminderSettings,
  now: string,
): Promise<void> {
  const statements = [
    db
      .prepare(
        "INSERT INTO settings(key, value, updated_at) VALUES('reminder_enabled', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
      )
      .bind(settings.enabled ? "true" : "false", now),
    db
      .prepare(
        "INSERT INTO settings(key, value, updated_at) VALUES('feishu_webhook_url', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
      )
      .bind(settings.webhookUrl, now),
    db
      .prepare(
        "INSERT INTO settings(key, value, updated_at) VALUES('feishu_webhook_secret', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
      )
      .bind(settings.webhookSecret || "", now),
    db
      .prepare(
        "INSERT INTO settings(key, value, updated_at) VALUES('default_reminder_advance', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
      )
      .bind(String(settings.defaultAdvance), now),
    db
      .prepare(
        "INSERT INTO settings(key, value, updated_at) VALUES('quit_followup_enabled', ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at",
      )
      .bind(String(settings.quitFollowupEnabled ?? false), now),
  ];
  await db.batch(statements);
}

async function checkAndSendReminders(
  db: DB,
  now: Date,
  settings: ReminderSettings,
): Promise<void> {
  if (!settings.enabled || !settings.webhookUrl) return;
  const currentDate = beijingDate(now);
  const rows = (
    await db
      .prepare(
        "SELECT * FROM tasks WHERE user_id=1 AND reminder_date>=? AND reminder_date<=? AND reminder_time!='' AND (reminded_at='' OR reminded_at IS NULL) AND done=0 AND deleted_at IS NULL AND COALESCE(cancelled_at,'')=''",
      )
      .bind(currentDate, addDays(currentDate, 1))
      .all<Row>()
  ).results;
  const tasks = rows.map(taskFromRow);
  for (const task of tasks) {
    const due = reminderAt(task);
    if (!Number.isFinite(due) || now.getTime() < due) continue;

    const priorityTag = task.priority ? " · 今日重点" : "";
    const advanceText =
      (task.reminderAdvance || 0) > 0
        ? `提前 ${task.reminderAdvance} 分钟提醒`
        : "准时提醒";
    const bucketNames: Record<string, string> = {
      today: "今天",
      three: "三天",
      week: "本周",
      month: "本月",
    };
    const bucketName = bucketNames[task.bucket] || task.bucket;

    const lines = [
      `🎯 计划：${task.title}`,
      `⏰ 时间：${task.reminderDate} ${task.reminderTime} (${advanceText})`,
      `📌 类别：${bucketName}计划${priorityTag}`,
    ];
    if (task.notes) lines.push(`📝 备注：${task.notes}`);

    try {
      await sendFeishuNotification(
        settings.webhookUrl,
        settings.webhookSecret || "",
        "四格计划 · 提醒",
        lines.join("\n"),
      );
      await db
        .prepare(
          "UPDATE tasks SET reminded_at=? WHERE id=? AND (reminded_at='' OR reminded_at IS NULL) AND reminder_date=? AND reminder_time=? AND reminder_advance=? AND done=0 AND deleted_at IS NULL AND COALESCE(cancelled_at,'')=''",
        )
        .bind(
          now.toISOString(),
          task.id,
          task.reminderDate,
          task.reminderTime,
          task.reminderAdvance || 0,
        )
        .run();
    } catch (e) {
      console.error("send feishu reminder failed", e);
    }
  }
}

async function checkAndSendQuitFollowups(
  db: DB,
  now: Date,
  settings: ReminderSettings,
): Promise<void> {
  if (settings.quitFollowupEnabled !== true || !settings.webhookUrl.trim()) return;
  await sendDueQuitFollowups(db, now.getTime(), () =>
    sendFeishuNotification(
      settings.webhookUrl,
      settings.webhookSecret || "",
      "四格计划 · 提醒",
      "你有一条待确认的戒烟回访",
    ),
  );
}

async function currentUser(
  db: DB,
  request: Request,
  now: string,
): Promise<string | null> {
  const token = cookieToken(request);
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  const row = await db
    .prepare(
      "SELECT u.username FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at>?",
    )
    .bind(await hash(token), now)
    .first<Row>();
  return row ? String(row.username) : null;
}
async function newSession(
  db: DB,
  request: Request,
  now: Date,
): Promise<string> {
  const token = randomToken();
  await db.batch([
    db
      .prepare(
        "INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,1,?)",
      )
      .bind(
        await hash(token),
        new Date(now.getTime() + 2592000000).toISOString(),
      ),
    db
      .prepare("DELETE FROM sessions WHERE expires_at<=?")
      .bind(now.toISOString()),
    db
      .prepare("DELETE FROM login_attempts WHERE expires_at<=?")
      .bind(now.toISOString()),
  ]);
  return sessionCookie(token, request);
}
async function readTasks(db: DB): Promise<Task[]> {
  return (
    await db
      .prepare(
        "SELECT * FROM tasks WHERE user_id=1 ORDER BY deleted_at DESC,done,priority DESC,created_at,id",
      )
      .all<Row>()
  ).results.map(taskFromRow);
}
async function goals(db: DB, now?: Date): Promise<RecurringPlan[]> {
  const today = now ? beijingDate(now) : beijingDate(new Date());
  return (
    await db
      .prepare(goalSelect + " ORDER BY p.created_at DESC,p.id")
      .bind(today)
      .all<Row>()
  ).results.map(goalFromRow);
}
async function findTask(db: DB, id: string): Promise<Task> {
  const row = await db
    .prepare(
      "SELECT * FROM tasks WHERE id=? AND user_id=1 AND deleted_at IS NULL",
    )
    .bind(id)
    .first<Row>();
  if (!row) throw new HttpError(404, "这项计划已被移除", "not_found");
  return taskFromRow(row);
}
async function taskRoute(
  request: Request,
  db: DB,
  now: Date,
  id?: string,
): Promise<Response> {
  const stamp = now.toISOString();
  if (request.method === "POST" && !id) {
    const body = await input(request, [
      "title",
      "notes",
      "bucket",
      "date",
      "priority",
      "reminderDate",
      "reminderTime",
      "reminderAdvance",
    ]);
    const task: Task = {
      id: randomToken(12),
      title: text(body.title),
      notes: text(body.notes, ""),
      bucket: text(body.bucket) as Task["bucket"],
      date: text(body.date),
      done: false,
      priority: body.priority === undefined ? false : boolean(body.priority),
      reminderDate:
        body.reminderDate === undefined ? undefined : text(body.reminderDate),
      reminderTime: body.reminderTime ? String(body.reminderTime) : undefined,
      reminderAdvance:
        body.reminderAdvance !== undefined && body.reminderAdvance !== null
          ? Number(body.reminderAdvance)
          : 0,
      version: 1,
      createdAt: stamp,
      updatedAt: stamp,
    };
    validateTask(task);
    await db
      .prepare(
        "INSERT INTO tasks(id,user_id,title,notes,bucket,scheduled_date,priority,created_at,updated_at,reminder_time,reminder_advance,reminder_date) VALUES(?,1,?,?,?,?,?,?,?,?,?,?)",
      )
      .bind(
        task.id,
        task.title,
        task.notes,
        task.bucket,
        task.date,
        task.priority ? 1 : 0,
        stamp,
        stamp,
        task.reminderTime || "",
        task.reminderAdvance || 0,
        task.reminderDate || "",
      )
      .run();
    return json(task, 201);
  }
  if (request.method === "PATCH" && id) {
    const body = await input(request, [
        "version",
        "title",
        "notes",
        "bucket",
        "date",
        "done",
        "priority",
        "reminderDate",
        "reminderTime",
        "reminderAdvance",
        "cancelledAt",
      ]),
      version = integer(body.version);
    const task = await findTask(db, id);
    if (task.version !== version) conflict();
    const wasDone = task.done;
    if (body.title !== undefined) task.title = text(body.title);
    if (body.notes !== undefined) task.notes = text(body.notes);
    if (body.bucket !== undefined)
      task.bucket = text(body.bucket) as Task["bucket"];
    const previousDate = task.date;
    const previousReminderDate = task.reminderDate;
    if (body.date !== undefined) {
      task.date = text(body.date);
      if (task.date !== previousDate && body.reminderDate === undefined)
        task.reminderDate = task.date;
    }
    if (body.reminderDate !== undefined)
      task.reminderDate = text(body.reminderDate);
    if (body.done !== undefined) task.done = boolean(body.done);
    if (body.priority !== undefined) task.priority = boolean(body.priority);
    if (body.reminderTime !== undefined) {
      const newTime = body.reminderTime ? String(body.reminderTime) : undefined;
      if (task.reminderTime !== newTime) task.remindedAt = undefined;
      task.reminderTime = newTime;
    }
    if (body.reminderAdvance !== undefined) {
      const newAdv =
        body.reminderAdvance !== null ? Number(body.reminderAdvance) : 0;
      if (task.reminderAdvance !== newAdv) task.remindedAt = undefined;
      task.reminderAdvance = newAdv;
    }
    if (body.cancelledAt !== undefined) {
      task.cancelledAt = body.cancelledAt ? text(body.cancelledAt) : undefined;
      if (task.cancelledAt) task.priority = false;
    }
    validateTask(task);
    if (task.reminderDate !== previousReminderDate) task.remindedAt = undefined;
    if (task.done && !wasDone) {
      task.completedAt = stamp;
      task.completionDateEstimated = false;
    } else if (!task.done) {
      task.completedAt = undefined;
      task.completionDateEstimated = false;
    }
    task.version++;
    task.updatedAt = stamp;
    const result = await db
      .prepare(
        "UPDATE tasks SET title=?,notes=?,bucket=?,scheduled_date=?,done=?,priority=?,version=version+1,updated_at=?,completed_at=?,completion_date_estimated=?,reminder_time=?,reminder_advance=?,reminded_at=?,cancelled_at=?,reminder_date=? WHERE id=? AND user_id=1 AND version=? AND deleted_at IS NULL",
      )
      .bind(
        task.title,
        task.notes,
        task.bucket,
        task.date,
        task.done ? 1 : 0,
        task.priority ? 1 : 0,
        stamp,
        task.completedAt || null,
        task.completionDateEstimated ? 1 : 0,
        task.reminderTime || "",
        task.reminderAdvance || 0,
        task.remindedAt || "",
        task.cancelledAt || null,
        task.reminderDate || "",
        id,
        version,
      )
      .run();
    if (!result.meta.changes) conflict();
    return json(task);
  }
  if (request.method === "DELETE" && id) {
    const body = await input(request, ["version"]);
    const result = await db
      .prepare(
        "UPDATE tasks SET deleted_at=?,updated_at=?,priority=0,version=version+1 WHERE id=? AND user_id=1 AND version=? AND deleted_at IS NULL",
      )
      .bind(stamp, stamp, id, integer(body.version))
      .run();
    if (!result.meta.changes) conflict();
    return new Response(null, { status: 204 });
  }
  throw new HttpError(404, "接口不存在", "not_found");
}
async function goalRoute(
  request: Request,
  db: DB,
  now: Date,
  id?: string,
): Promise<Response> {
  const today = beijingDate(now),
    stamp = now.toISOString();
  await generateRecurringTasks(db, now);
  if (request.method === "GET" && !id) return json(await goals(db, now));
  if (request.method === "POST" && !id) {
    const body = await input(request, ["title", "notes", "start", "end"]);
    const goal: RecurringPlan = {
      id: randomToken(12),
      title: text(body.title),
      notes: text(body.notes, ""),
      start: text(body.start),
      end: text(body.end),
      status: "active",
      effectiveDate: today,
      version: 1,
      createdAt: stamp,
      updatedAt: stamp,
      generated: 0,
      completed: 0,
      missed: 0,
    };
    validateGoal(goal);
    if (goal.start < today) bad("开始日期不能早于今天");
    await db
      .prepare(
        "INSERT INTO recurring_plans(id,user_id,title,notes,start_date,end_date,status,effective_date,created_at,updated_at) VALUES(?,1,?,?,?,?,'active',?,?,?)",
      )
      .bind(
        goal.id,
        goal.title,
        goal.notes,
        goal.start,
        goal.end,
        goal.effectiveDate,
        stamp,
        stamp,
      )
      .run();
    await generateRecurringTasks(db, now);
    return json(goal, 201);
  }
  if (request.method === "PATCH" && id) {
    const body = await input(request, [
        "version",
        "title",
        "notes",
        "end",
        "status",
      ]),
      version = integer(body.version);
    const row = await db
      .prepare(goalSelect + " AND p.id=?")
      .bind(today, id)
      .first<Row>();
    if (!row) throw new HttpError(404, "目标不存在", "not_found");
    const goal = goalFromRow(row);
    if (goal.version !== version) conflict();
    if (goal.status === "stopped")
      throw new HttpError(409, "已停止的目标保留为历史，请新建目标", "stopped");
    const currentRevision =
      body.status === "active"
        ? await db
            .prepare(
              "SELECT title,notes,end_date,status FROM recurring_revisions WHERE plan_id=? AND effective_date<=? ORDER BY effective_date DESC LIMIT 1",
            )
            .bind(id, today)
            .first<Row>()
        : null;
    const resuming =
      body.status === "active" &&
      (goal.status === "paused" || currentRevision?.status === "paused");
    if (body.title !== undefined) goal.title = text(body.title);
    if (body.notes !== undefined) goal.notes = text(body.notes);
    if (body.end !== undefined) goal.end = text(body.end);
    if (body.status !== undefined)
      goal.status = text(body.status) as RecurringPlan["status"];
    validateGoal(goal);
    goal.effectiveDate = resuming ? today : addDays(today, 1);
    if (body.end !== undefined && goal.end < addDays(today, 1))
      bad("新的截止日期不能早于明天");
    goal.version++;
    goal.updatedAt = stamp;
    const mutationId = randomToken(16);
    const statements = [
      db
        .prepare(
          "UPDATE recurring_plans SET title=?,notes=?,end_date=?,status=?,effective_date=?,version=version+1,updated_at=?,mutation_id=?,generated_until=CASE WHEN ?=1 AND generated_until>=? THEN ? ELSE generated_until END WHERE id=? AND user_id=1 AND version=? AND status<>'stopped'",
        )
        .bind(
          goal.title,
          goal.notes,
          goal.end,
          goal.status,
          goal.effectiveDate,
          stamp,
          mutationId,
          resuming ? 1 : 0,
          today,
          addDays(today, -1),
          id,
          version,
        ),
    ];
    if (resuming && currentRevision) {
      // A concurrent request can win the same version; only this mutation may
      // update its revisions, and all statements still commit in one batch.
      // Keep today's content and tomorrow's pending edits at their original dates.
      const resumedPlan =
        "EXISTS(SELECT 1 FROM recurring_plans WHERE id=? AND version=? AND mutation_id=? AND status='active' AND effective_date=?)";
      statements.push(
        db
          .prepare(
            `UPDATE recurring_revisions SET title=?,notes=?,end_date=? WHERE plan_id=? AND effective_date=? AND ${resumedPlan}`,
          )
          .bind(
            currentRevision.title,
            currentRevision.notes,
            currentRevision.end_date,
            id,
            today,
            id,
            goal.version,
            mutationId,
            today,
          ),
        db
          .prepare(
            `UPDATE recurring_revisions SET status='active' WHERE plan_id=? AND effective_date>? AND ${resumedPlan}`,
          )
          .bind(id, today, id, goal.version, mutationId, today),
      );
      if (
        body.title !== undefined ||
        body.notes !== undefined ||
        body.end !== undefined
      ) {
        statements.push(
          db
            .prepare(
              `INSERT INTO recurring_revisions(plan_id,effective_date,title,notes,end_date,status)
               SELECT ?,?,?,?,?,'active' WHERE ${resumedPlan}
               ON CONFLICT(plan_id,effective_date) DO UPDATE SET title=excluded.title,notes=excluded.notes,end_date=excluded.end_date,status=excluded.status`,
            )
            .bind(
              id,
              addDays(today, 1),
              goal.title,
              goal.notes,
              goal.end,
              id,
              goal.version,
              mutationId,
              today,
            ),
        );
      }
    }
    const [result] = await db.batch(statements);
    if (!result.meta.changes) conflict();
    if (resuming) await generateRecurringTasks(db, now);
    return json(goal);
  }
  throw new HttpError(404, "接口不存在", "not_found");
}

async function getRecurringHistory(
  db: DB,
  planId: string,
  now: Date,
): Promise<RecurringHistory> {
  const today = beijingDate(now);

  const planRow = await db
    .prepare("SELECT * FROM recurring_plans WHERE id=? AND user_id=1")
    .bind(planId)
    .first<Row>();
  if (!planRow) throw new HttpError(404, "目标不存在", "not_found");

  const revRows = (
    await db
      .prepare(
        "SELECT effective_date, status, end_date FROM recurring_revisions WHERE plan_id=? ORDER BY effective_date ASC",
      )
      .bind(planId)
      .all<Row>()
  ).results;

  const taskRows = (
    await db
      .prepare(
        "SELECT t.id, o.scheduled_date, t.done, t.version, t.completed_at FROM recurring_occurrences o JOIN tasks t ON t.id=o.task_id WHERE o.plan_id=? AND t.user_id=1 AND t.deleted_at IS NULL ORDER BY o.scheduled_date ASC",
      )
      .bind(planId)
      .all<Row>()
  ).results;

  const tasksByDate = new Map<
    string,
    { id: string; done: boolean; version: number; completedAt?: string }
  >();
  for (const t of taskRows) {
    tasksByDate.set(String(t.scheduled_date), {
      id: String(t.id),
      done: Boolean(t.done),
      version: Number(t.version),
      completedAt: t.completed_at ? String(t.completed_at) : undefined,
    });
  }

  const start = String(planRow.start_date);
  const end = String(planRow.end_date);
  const records: RecurringRecord[] = [];

  let nextRevision = 0;
  let revStatus = String(planRow.status);
  let revEnd = end;
  for (let cur = start; cur <= end; cur = addDays(cur, 1)) {
    while (
      nextRevision < revRows.length &&
      String(revRows[nextRevision].effective_date) <= cur
    ) {
      const revision = revRows[nextRevision++];
      revStatus = String(revision.status);
      revEnd = String(revision.end_date);
    }
    if (revStatus === "stopped" || cur > revEnd) continue;

    const t = tasksByDate.get(cur);
    let status: RecurringDayStatus;
    if (t && t.done) {
      status = "completed";
    } else if (revStatus === "paused") {
      status = "paused";
    } else if (cur > today) {
      status = "upcoming";
    } else if (cur === today) {
      status = "pending";
    } else {
      status = "missed";
    }

    records.push({
      date: cur,
      status,
      done: t ? t.done : false,
      taskId: t?.id,
      version: t?.version,
      completedAt: t?.completedAt,
    });
  }

  let completedDays = 0;
  let missedDays = 0;
  let passedDays = 0;
  let longestStreak = 0;
  let run = 0;

  for (const r of records) {
    if (r.date <= today) {
      passedDays++;
      if (r.status === "completed") {
        completedDays++;
        run++;
        if (run > longestStreak) longestStreak = run;
      } else if (r.status === "missed") {
        missedDays++;
        run = 0;
      } else if (r.status === "pending") {
        run = 0;
      }
    }
  }

  let currentStreak = 0;
  let startIdx = records.length - 1;
  while (startIdx >= 0 && records[startIdx].date > today) startIdx--;
  if (startIdx >= 0 && records[startIdx].status === "pending") startIdx--;
  for (let i = startIdx; i >= 0; i--) {
    if (records[i].status === "paused") continue;
    if (records[i].status !== "completed") break;
    currentStreak++;
  }

  return {
    planId,
    totalDays: records.length,
    passedDays,
    completedDays,
    missedDays,
    currentStreak,
    longestStreak,
    records,
  };
}

async function recurringCheckinRoute(
  request: Request,
  db: DB,
  now: Date,
  planId: string,
): Promise<Response> {
  const today = beijingDate(now);
  const stamp = now.toISOString();
  const body = await input(request, ["date", "done"]);
  const targetDate = text(body.date);
  parseDate(targetDate);

  const planRow = await db
    .prepare("SELECT * FROM recurring_plans WHERE id=? AND user_id=1")
    .bind(planId)
    .first<Row>();
  if (!planRow) throw new HttpError(404, "目标不存在", "not_found");

  const start = String(planRow.start_date);
  const end = String(planRow.end_date);
  if (targetDate < start || targetDate > end) {
    bad("打卡日期超出目标计划周期");
  }
  if (targetDate > today) {
    bad("不能为未来日期打卡");
  }

  const revision = await db
    .prepare(
      "SELECT status,end_date FROM recurring_revisions WHERE plan_id=? AND effective_date<=? ORDER BY effective_date DESC LIMIT 1",
    )
    .bind(planId, targetDate)
    .first<Row>();
  if (
    !revision ||
    revision.status !== "active" ||
    targetDate > String(revision.end_date)
  ) {
    bad("该日期不在有效打卡周期内");
  }

  await generateRecurringTasks(db, now);
  const occurrence = await db
    .prepare(
      "SELECT task_id FROM recurring_occurrences WHERE plan_id=? AND scheduled_date=?",
    )
    .bind(planId, targetDate)
    .first<Row>();

  const existing = await db
    .prepare("SELECT * FROM tasks WHERE id=? AND user_id=1")
    .bind(occurrence ? String(occurrence.task_id) : "")
    .first<Row>();
  if (!existing) {
    throw new HttpError(409, "这次打卡记录已永久删除，无法恢复", "purged");
  }

  let nextDone: boolean;
  if (body.done !== undefined) {
    nextDone = boolean(body.done);
  } else {
    nextDone = !existing.done;
  }

  const result = await db
    .prepare(
      "UPDATE tasks SET done=?,completed_at=CASE WHEN ?=1 THEN COALESCE(completed_at,?) ELSE NULL END,completion_date_estimated=0,deleted_at=NULL,cancelled_at=NULL,priority=0,updated_at=?,version=version+1 WHERE id=? AND user_id=1",
    )
    .bind(nextDone ? 1 : 0, nextDone ? 1 : 0, stamp, stamp, existing.id)
    .run();
  if (!result.meta.changes) {
    throw new HttpError(409, "这次打卡记录已永久删除，无法恢复", "purged");
  }

  const history = await getRecurringHistory(db, planId, now);
  return json(history);
}
async function quote(
  db: DB,
  env: Env,
  now: Date,
  previous?: string,
): Promise<Response> {
  const date = beijingDate(now);
  if (previous === undefined) {
    const saved = await db
      .prepare("SELECT * FROM daily_quotes WHERE date=?")
      .bind(date)
      .first<Row>();
    if (saved) return json({ ...saved, fallback: !!saved.fallback });
  }
  const fallbackIndex =
    (Math.floor(
      (Date.parse(date) - Date.parse(date.slice(0, 4) + "-01-01")) / 86400000,
    ) +
      1) %
    defaultQuotes.length;
  const previousFallbackIndex = defaultQuotes.findIndex(
    (text) => text === previous,
  );
  const q: DailyQuote = {
    date,
    text:
      defaultQuotes[
        previousFallbackIndex < 0
          ? fallbackIndex
          : (previousFallbackIndex + 1) % defaultQuotes.length
      ],
    author: "",
    source: "内置文案",
    fallback: true,
  };
  try {
    const response = await fetch(
      env.QUOTE_URL ||
        "https://api.vsaa.cn/api/quote/index.php?type=%E9%BC%93%E5%8A%B1",
      { signal: AbortSignal.timeout(3000) },
    );
    if (!response.ok) throw new Error("unavailable");
    const body = (await readBoundedJson(response)) as {
      text?: unknown[];
      author?: unknown[];
    };
    const value =
      typeof body.text?.[0] === "string"
        ? body.text[0].trim().replace(/\s+/g, " ")
        : "";
    if (value && value !== previous && [...value].length <= 160) {
      q.text = value;
      q.author =
        typeof body.author?.[0] === "string" && [...body.author[0]].length <= 80
          ? body.author[0].trim()
          : "";
      q.source = "万象语录";
      q.fallback = false;
    }
  } catch {
    /* A failed upstream never blocks using plans. */
  }
  const written = await db
    .prepare(
      `INSERT INTO daily_quotes(date,text,author,source,fallback) VALUES(?,?,?,?,?)
       ON CONFLICT(date) DO UPDATE SET text=excluded.text, author=excluded.author,
         source=excluded.source, fallback=excluded.fallback WHERE ?
       RETURNING *`,
    )
    .bind(
      date,
      q.text,
      q.author,
      q.source,
      Number(q.fallback),
      Number(previous !== undefined),
    )
    .first<Row>();
  const winner =
    written ??
    (await db
      .prepare("SELECT * FROM daily_quotes WHERE date=?")
      .bind(date)
      .first<Row>());
  return json(winner ? { ...winner, fallback: !!winner.fallback } : q);
}
async function api(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url),
    path = url.pathname,
    now = new Date(env.TEST_NOW || Date.now()),
    stamp = now.toISOString();
  const db: DB = env.DB.withSession("first-primary");
  if (!["GET", "HEAD"].includes(request.method)) {
    const origin = request.headers.get("Origin");
    if (origin && origin !== url.origin)
      throw new HttpError(403, "请求来源无效，请刷新页面", "origin");
    if (request.headers.get("Sec-Fetch-Site") === "cross-site")
      throw new HttpError(403, "请求来源无效", "origin");
  }
  if (path === "/api/health" && request.method === "GET") {
    await db.prepare("SELECT 1").first();
    return json({ status: "ok" });
  }
  if (path === "/api/session" && request.method === "GET") {
    const owner = await db.prepare("SELECT id FROM users WHERE id=1").first(),
      username = await currentUser(db, request, stamp);
    return json({
      configured: !!owner,
      user: username ? await loadAccountUser(db, username) : null,
    });
  }
  if (path === "/api/setup" && request.method === "POST") {
    if (await db.prepare("SELECT id FROM users WHERE id=1").first())
      throw new HttpError(409, "账号已经设置，请直接登录", "configured");
    const body = await input(request, ["username", "password", "accessKey"]);
    if (!env.BOOTSTRAP_TOKEN)
      throw new HttpError(
        503,
        "首次账号初始化暂未开放，请联系部署者",
        "unavailable",
      );
    if (
      typeof body.accessKey !== "string" ||
      !equal(body.accessKey, env.BOOTSTRAP_TOKEN)
    )
      throw new HttpError(403, "初始化密钥不正确", "bootstrap");
    const { username, password } = credentials(body),
      encoded = await passwordHash(password);
    const result = await db
      .prepare(
        "INSERT OR IGNORE INTO users(id,username,password_hash,created_at) VALUES(1,?,?,?)",
      )
      .bind(username, encoded, stamp)
      .run();
    if (!result.meta.changes)
      throw new HttpError(409, "账号已经设置，请直接登录", "configured");
    const response = json(await loadAccountUser(db, username), 201);
    response.headers.set("Set-Cookie", await newSession(db, request, now));
    return response;
  }
  if (path === "/api/login" && request.method === "POST") {
    const ip = await hash(request.headers.get("CF-Connecting-IP") || "local"),
      attempt = await db
        .prepare(
          "SELECT failures FROM login_attempts WHERE ip_hash=? AND expires_at>?",
        )
        .bind(ip, stamp)
        .first<Row>();
    if (Number(attempt?.failures || 0) >= 10)
      throw new HttpError(429, "尝试次数过多，请 15 分钟后再试", "rate_limit");
    const body = await input(request, ["username", "password"]);
    const username = text(body.username).trim(),
      password = text(body.password);
    if (new TextEncoder().encode(password).length > 72)
      bad("密码最多 72 个字节");
    const owner = await db
      .prepare("SELECT username,password_hash FROM users WHERE id=1")
      .first<Row>();
    if (
      !owner ||
      !(await verifyPassword(password, String(owner.password_hash))) ||
      username !== owner.username
    ) {
      await db
        .prepare(
          "INSERT INTO login_attempts(ip_hash,failures,expires_at) VALUES(?,1,?) ON CONFLICT(ip_hash) DO UPDATE SET failures=CASE WHEN expires_at>? THEN failures+1 ELSE 1 END,expires_at=CASE WHEN expires_at>? THEN expires_at ELSE excluded.expires_at END",
        )
        .bind(ip, new Date(now.getTime() + 900000).toISOString(), stamp, stamp)
        .run();
      throw new HttpError(401, "登录账号或密码不正确", "credentials");
    }
    await db
      .prepare("DELETE FROM login_attempts WHERE ip_hash=?")
      .bind(ip)
      .run();
    const response = json(await loadAccountUser(db, username));
    response.headers.set("Set-Cookie", await newSession(db, request, now));
    return response;
  }
  const username = await currentUser(db, request, stamp);
  if (!username) throw new HttpError(401, "请先登录", "unauthorized");
  if (path === "/api/account/profile" && request.method === "PUT")
    return json(await saveAccountProfile(db, username, request, stamp));
  if (path === "/api/logout" && request.method === "POST") {
    await db
      .prepare("DELETE FROM sessions WHERE token_hash=?")
      .bind(await hash(cookieToken(request)))
      .run();
    return new Response(null, {
      status: 204,
      headers: { "Set-Cookie": sessionCookie("", request, true) },
    });
  }
  if (path === "/api/account/password" && request.method === "PUT") {
    const body = await input(request, ["currentPassword", "newPassword"]);
    const currentPassword = text(body.currentPassword);
    const newPassword = validatePasswordInput(body.newPassword, "新密码");
    const owner = await db
      .prepare("SELECT password_hash FROM users WHERE id=1")
      .first<Row>();
    if (
      !owner ||
      !(await verifyPassword(currentPassword, String(owner.password_hash)))
    ) {
      throw new HttpError(401, "当前密码不正确", "credentials");
    }
    const nextHash = await passwordHash(newPassword);
    const currentTokenHash = await hash(cookieToken(request));
    await db.batch([
      db
        .prepare("UPDATE users SET password_hash=? WHERE id=1")
        .bind(nextHash),
      db
        .prepare("DELETE FROM sessions WHERE user_id=1 AND token_hash<>?")
        .bind(currentTokenHash),
    ]);
    return json({ status: "ok" });
  }
  if (path === "/api/tasks" && request.method === "POST")
    return taskRoute(request, db, now);
  const taskMatch = path.match(/^\/api\/tasks\/([a-f0-9]{24})$/);
  if (taskMatch) return taskRoute(request, db, now, taskMatch[1]);
  const trashMatch = path.match(/^\/api\/trash\/([a-f0-9]{24})(\/restore)?$/);
  if (trashMatch) {
    const body = await input(request, ["version"]),
      version = integer(body.version);
    let statement: D1PreparedStatement;
    if (trashMatch[2] && request.method === "POST")
      statement = db
        .prepare(
          "UPDATE tasks SET deleted_at=NULL,updated_at=?,priority=0,version=version+1 WHERE id=? AND user_id=1 AND version=? AND deleted_at IS NOT NULL",
        )
        .bind(stamp, trashMatch[1], version);
    else if (!trashMatch[2] && request.method === "DELETE")
      statement = db
        .prepare(
          "DELETE FROM tasks WHERE id=? AND user_id=1 AND version=? AND deleted_at IS NOT NULL",
        )
        .bind(trashMatch[1], version);
    else throw new HttpError(404, "接口不存在", "not_found");
    const result = await statement.run();
    if (!result.meta.changes) conflict();
    return new Response(null, { status: 204 });
  }
  if (path === "/api/recurring") return goalRoute(request, db, now);
  const goalMatch = path.match(/^\/api\/recurring\/([a-f0-9]{24})$/);
  if (goalMatch) return goalRoute(request, db, now, goalMatch[1]);
  const recordsMatch = path.match(
    /^\/api\/recurring\/([a-f0-9]{24})\/records$/,
  );
  if (recordsMatch && request.method === "GET") {
    await generateRecurringTasks(db, now);
    return json(await getRecurringHistory(db, recordsMatch[1], now));
  }
  const checkinMatch = path.match(
    /^\/api\/recurring\/([a-f0-9]{24})\/checkin$/,
  );
  if (checkinMatch && request.method === "POST") {
    return recurringCheckinRoute(request, db, now, checkinMatch[1]);
  }
  if (path === "/api/quote") {
    if (request.method === "GET") return quote(db, env, now);
    if (request.method === "POST") {
      const body = await input(request, ["text"], 2048);
      const previous = text(body.text);
      if (!previous || [...previous].length > 160) bad("当前语录无效");
      return quote(db, env, now, previous);
    }
  }
  if (path === "/api/resources" && request.method === "GET") {
    const result = await db
      .prepare("SELECT COUNT(*) AS count FROM sqlite_schema")
      .run();
    return json({
      memory: {
        usedBytes: null,
        source: "worker_unavailable",
        limitBytes: 134217728,
      },
      storage: {
        usedBytes: Number.isFinite(result.meta.size_after)
          ? result.meta.size_after
          : null,
        source: "d1",
      },
      cloudflareConnected: true,
      updatedAt: stamp,
    });
  }
  if (path === "/api/board" && request.method === "GET") {
    const date = url.searchParams.get("date") || beijingDate(now),
      bounds = periods(date);
    await generateRecurringTasks(db, now);
    const tasks = await readTasks(db);
    const buckets: Record<Task["bucket"], Task[]> = {
        today: [],
        three: [],
        week: [],
        month: [],
      },
      carryovers: Task[] = [],
      cancelled: Task[] = [],
      trash: Task[] = [];
    let nextReminder: Board["nextReminder"];
    let nextReminderTime = Infinity;
    const nowTime = now.getTime();
    for (const task of tasks) {
      if (task.deletedAt) {
        trash.push(task);
        continue;
      }
      if (task.cancelledAt) {
        cancelled.push(task);
        continue;
      }
      if (!task.done && !task.remindedAt) {
        const time = reminderAt(task);
        if (time >= nowTime && time < nextReminderTime) {
          nextReminderTime = time;
          nextReminder = { title: task.title, at: new Date(time).toISOString() };
        }
      }
      const projected = projectTask(task, date, bounds);
      if (projected.placement === "carryover") carryovers.push(projected.task);
      else if (projected.placement)
        buckets[projected.placement].push(projected.task);
    }
    return json({
      date,
      periods: bounds,
      buckets,
      carryovers,
      cancelled,
      trash,
      recurringPlans: await goals(db, now),
      statistics: statistics(tasks, now),
      reminderSettings: await loadReminderSettings(db),
      nextReminder,
      syncedAt: stamp,
    });
  }
  if (path === "/api/settings/reminder") {
    if (request.method === "GET") {
      return json(await loadReminderSettings(db));
    }
    if (request.method === "PUT") {
      const body = await input(request, [
        "enabled",
        "webhookUrl",
        "webhookSecret",
        "defaultAdvance",
        "quitFollowupEnabled",
      ]);
      const webhookUrl = text(body.webhookUrl, "").trim();
      const webhookSecret = text(body.webhookSecret, "").trim();
      const enabled = boolean(body.enabled);
      const quitFollowupEnabled =
        body.quitFollowupEnabled === undefined
          ? ((await loadReminderSettings(db)).quitFollowupEnabled ?? false)
          : boolean(body.quitFollowupEnabled);
      const defaultAdvance =
        body.defaultAdvance !== undefined ? Number(body.defaultAdvance) : 0;
      if ((enabled || quitFollowupEnabled) && !webhookUrl)
        bad("开启提醒需填写飞书机器人 Webhook 地址");
      if (defaultAdvance < 0 || defaultAdvance > 120) bad("提前时间无效");
      const settings: ReminderSettings = {
        enabled,
        webhookUrl,
        webhookSecret,
        defaultAdvance,
        quitFollowupEnabled,
      };
      await saveReminderSettings(db, settings, stamp);
      return json(settings);
    }
  }
  if (path === "/api/settings/reminder/test" && request.method === "POST") {
    const body = await input(request, ["webhookUrl", "webhookSecret"]);
    let webhookUrl = text(body.webhookUrl, "").trim();
    let webhookSecret = text(body.webhookSecret, "").trim();
    if (!webhookUrl) {
      const current = await loadReminderSettings(db);
      if (current.webhookUrl) {
        webhookUrl = current.webhookUrl;
        if (!webhookSecret) webhookSecret = current.webhookSecret || "";
      }
    }
    if (!webhookUrl) bad("请先填写飞书机器人 Webhook 地址");
    const testMsg = `🎉 这是一条来自四格计划的测试通知！\n⏰ 发送时间：${now.toISOString()}\n✅ 飞书自定义机器人连接成功，到点将为你推送计划提醒。`;
    await sendFeishuNotification(
      webhookUrl,
      webhookSecret,
      "四格计划 · 测试提醒",
      testMsg,
    );
    return json({
      status: "ok",
      message: "测试提醒已发送，请检查飞书群聊或单聊消息",
    });
  }
  if (path === "/api/statistics" && request.method === "GET") {
    const value = url.searchParams.get("year");
    let year = 0;
    if (value !== null) {
      year = Number(value);
      if (
        !/^\d{1,4}$/.test(value) ||
        year < 1 ||
        year > Number(beijingDate(now).slice(0, 4))
      )
        bad("请选择有效年份");
    }
    await generateRecurringTasks(db, now);
    return json(statistics(await readTasks(db), now, year));
  }
  if (path === "/api/statistics/day" && request.method === "GET") {
    const date = url.searchParams.get("date") || beijingDate(now);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      bad("日期格式无效，请输入 YYYY-MM-DD");
    }
    await generateRecurringTasks(db, now);
    const tasks = await readTasks(db);
    return json(dayDetail(tasks, date));
  }
  if (path === "/api/assistant/speech/settings") {
    if (request.method === "GET") return json(await loadSpeechBinding(db));
    if (request.method === "PUT") {
      const body = await input(request, ["providerId", "model", "voice"]);
      return json(await saveSpeechBinding(db, body, stamp));
    }
  }
  if (path === "/api/assistant/speech" && request.method === "POST") {
    const body = await input(request, ["text", "preview"], 32 * 1024);
    return synthesizeSpeech(db, body, request.signal);
  }
  if (path === "/api/diary/entries" && request.method === "GET") {
    return json(
      await listPersonalDiaryPage(
        db,
        url.searchParams.get("before"),
        url.searchParams.get("month"),
        now,
      ),
    );
  }
  if (path === "/api/diary" && request.method === "POST") {
    const body = await input(
      request,
      ["content", "date", "requestId"],
      128 * 1024,
    );
    const date = diaryDate(text(body.date), now);
    return json(await createPersonalDiary(db, date, body), 201);
  }
  const entry = /^\/api\/diary\/(\d+)$/.exec(path);
  if (entry) {
    const id = Number(entry[1]);
    if (!Number.isSafeInteger(id) || id < 1) bad("日记编号无效");
    if (request.method === "GET") return json(await loadPersonalDiary(db, id));
    if (request.method === "PUT") {
      const body = await input(
        request,
        ["content", "date", "version"],
        128 * 1024,
      );
      const date = diaryDate(text(body.date), now);
      return json(await savePersonalDiary(db, id, date, body));
    }
  }
  if (path === "/api/assistant/diary") {
    const month = url.searchParams.get("month");
    if (request.method === "GET" && month !== null)
      return json(await listMascotDiary(db, month, now));
    const date = diaryDate(url.searchParams.get("date"), now);
    if (request.method === "GET") return json(await loadMascotDiary(db, date));
    if (request.method === "PUT") {
      const body = await input(request, ["content", "version"], 128 * 1024);
      return json(await saveMascotDiaryNote(db, date, body));
    }
  }
  if (path === "/api/assistant/settings") {
    if (request.method === "GET") return json(await loadMascotSettings(db));
    if (request.method === "PUT") {
      const body = await input(
        request,
        [
          "providerId",
          "model",
          "persona",
          "mascotPersona",
          "personality",
          "personalityOverrides",
        ],
        256 * 1024,
      );
      return json(await saveMascotSettings(db, body, stamp));
    }
  }
  if (path === "/api/assistant/conversation" && request.method === "GET")
    return json(await loadMascotConversation(db, now));
  if (path === "/api/assistant/small-talk" && request.method === "POST") {
    const body = await input(request, ["scene", "recent", "preview"]);
    return json(await generateSmallTalk(db, body, cookieToken(request), now, request.signal));
  }
  if (path === "/api/settings/mcp") {
    if (request.method === "GET") return json(await loadMcpConfig(db));
    if (request.method === "PUT") {
      const body = await input(request, ["mcpServers", "$schema"], mcpConfigMaxBytes);
      return json(await saveMcpConfig(db, body, stamp));
    }
  }
  if (path === "/api/chat/roles") {
    if (request.method === "GET") return json(await listAiChatRoles(db));
    if (request.method === "POST") {
      const body = await input(
        request,
        ["name", "description", "instructions"],
        32 * 1024,
      );
      return json(await saveAiChatRole(db, body), 201);
    }
  }
  const chatRole = path.match(/^\/api\/chat\/roles\/([a-z0-9_]+)$/);
  if (chatRole && request.method === "PUT") {
    const body = await input(
      request,
      ["name", "description", "instructions"],
      32 * 1024,
    );
    return json(await saveAiChatRole(db, body, chatRole[1]));
  }
  if (path === "/api/chat/skills") {
    if (request.method === "GET") return json({ skills: await listAiChatSkills(db) });
    const maxBytes = 6 * AI_CHAT_SKILL_FILE_MAX_BYTES + 128;
    if (request.method === "POST") {
      const body = await input(
        request,
        ["name", "description", "instructions"],
        maxBytes,
      );
      return json(await createAiChatSkill(db, body), 201);
    }
    if (request.method === "PUT") {
      const body = await input(request, ["markdown"], maxBytes);
      return json(await importAiChatSkill(db, body.markdown));
    }
  }
  if (path === "/api/chat/sessions" && request.method === "GET")
    return json(
      await listAiChatSessions(
        db,
        url.searchParams.get("space"),
        url.searchParams.get("cursor"),
      ),
    );
  const chatSession = path.match(/^\/api\/chat\/sessions\/([a-f0-9]{24})$/);
  if (chatSession) {
    const id = chatSession[1];
    if (request.method === "GET") return json(await getAiChatSession(db, id));
    if (request.method === "PATCH") {
      const body = await input(request, [
        "title",
        "persona",
        "providerId",
        "model",
        "includeContext",
      ]);
      return json(await updateAiChatSession(db, id, body, stamp));
    }
    if (request.method === "DELETE") {
      await deleteAiChatSession(db, id);
      return new Response(null, { status: 204 });
    }
  }
  if (path === "/api/chat/send" && request.method === "POST") {
    const body = await input(
      request,
      [
        "sessionId",
        "requestId",
        "content",
        "persona",
        "providerId",
        "model",
        "includeContext",
        "reasoningEffort",
        "opening",
        "space",
      ],
      64 * 1024,
    );
    if (request.headers.get("Accept")?.includes("application/x-ndjson"))
      return streamAiChatSend(db, body, now, cookieToken(request), request.signal);
    return json(await sendAiChatMessage(db, body, now, cookieToken(request), request.signal));
  }
  const chatSend = path.match(/^\/api\/chat\/send\/([a-f0-9]{32})$/);
  if (chatSend && request.method === "DELETE") {
    await cancelAiChatSend(db, chatSend[1], now);
    return new Response(null, { status: 204 });
  }
  if (path === "/api/settings/llm-providers") {
    if (request.method === "GET") {
      return json({
        providers: (await loadLlmProviders(db)).map(toPublicLlmProvider),
      });
    }
    if (request.method === "PUT") {
      const body = await input(
        request,
        [
          "id",
          "name",
          "protocol",
          "baseUrl",
          "defaultModel",
          "models",
          "apiKey",
          "clearApiKey",
        ],
        128 * 1024,
      );
      return json(await saveLlmProvider(db, body, stamp));
    }
  }
  const providerMatch = path.match(
    /^\/api\/settings\/llm-providers\/([a-zA-Z0-9_-]+)$/,
  );
  if (providerMatch && request.method === "DELETE") {
    const providers = await deleteLlmProvider(db, providerMatch[1]);
    return json({ providers: providers.map(toPublicLlmProvider) });
  }
  if (
    path === "/api/settings/llm-providers/models" &&
    request.method === "POST"
  ) {
    const body = await input(request, [
      "providerId",
      "protocol",
      "baseUrl",
      "apiKey",
    ]);
    return json(await fetchAiModels(db, body));
  }
  if (
    path === "/api/settings/llm-providers/test" &&
    request.method === "POST"
  ) {
    const body = await input(request, [
      "providerId",
      "protocol",
      "baseUrl",
      "model",
      "apiKey",
    ]);
    const reply = await testLlmProvider(await resolveLlmConnection(db, body));
    return json({ status: "ok", reply });
  }
  if (path === "/api/settings/advice") {
    if (request.method === "GET") return json(await loadAdviceSettings(db));
    if (request.method === "PUT") {
      const body = await input(request, ["enabled", "providerId", "model"]);
      return json(
        await saveAdviceSettings(
          db,
          {
            enabled: boolean(body.enabled),
            providerId: text(body.providerId, "").trim(),
            model: text(body.model, "").trim(),
          },
          stamp,
        ),
      );
    }
  }
  if (path === "/api/settings/advice/test" && request.method === "POST") {
    const body = await input(request, ["providerId", "model"]);
    const current = await loadAdviceSettings(db);
    const providerId = text(body.providerId, current.providerId).trim();
    const model = text(
      body.model,
      providerId === current.providerId ? current.model : "",
    ).trim();
    const advice = await requestAdviceWithBinding(
      db,
      now,
      { providerId, model },
    );
    return json({ status: "ok", advice });
  }
  if (path === "/api/quit" || path.startsWith("/api/quit/")) {
    return quitRoute(request, db, now, path.slice("/api/quit".length));
  }
  if (path === "/api/export" && request.method === "GET") {
    await generateRecurringTasks(db, now);
    const response = json({
      formatVersion: 2,
      exportedAt: stamp,
      tasks: (await readTasks(db)).filter((t) => !t.deletedAt),
      recurringPlans: await goals(db, now),
      quit: await exportQuitState(db, now),
    });
    response.headers.set(
      "Content-Disposition",
      'attachment; filename="four-plans.json"',
    );
    return response;
  }
  throw new HttpError(404, "接口不存在", "not_found");
}
export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    if (!new URL(request.url).pathname.startsWith("/api"))
      return env.ASSETS.fetch(request);
    let response: Response;
    try {
      response = await api(request, env);
    } catch (error) {
      const failure = apiError(error);
      response = json(
        { error: failure.message, code: failure.code },
        failure.status,
      );
    }
    if (!response.headers.has("Cache-Control")) {
      response.headers.set("Cache-Control", "no-store");
    }
    response.headers.set("X-Content-Type-Options", "nosniff");
    response.headers.set("X-Frame-Options", "DENY");
    response.headers.set("Referrer-Policy", "same-origin");
    return response;
  },
  async scheduled(_controller: ScheduledController, env: Env): Promise<void> {
    const now = new Date(env.TEST_NOW || Date.now());
    const settings = await loadReminderSettings(env.DB);
    await Promise.all([
      checkAndSendReminders(env.DB, now, settings),
      checkAndSendQuitFollowups(env.DB, now, settings),
    ]);
  },
} satisfies ExportedHandler<Env>;
