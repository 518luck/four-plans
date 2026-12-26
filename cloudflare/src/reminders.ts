import { readUpstreamJson, upstreamDetails, upstreamError } from "./upstream";
import {
  PLAN_BUCKETS,
  type ReminderSettings,
  type Task,
} from "../../shared/contracts";
import { addDays, beijingDate, reminderAt } from "../../shared/planDates.mjs";
import { logger } from "../../shared/logger";
import { httpErrorFields } from "./http";
import {
  bad,
  boolean,
  HttpError,
  reminderAdvance,
  taskFromRow,
  taskPlacement,
  text,
  type Row,
} from "./domain";
import { sendDueQuitFollowups } from "./quitCoach";

type DB = Pick<D1Database, "prepare" | "batch">;

export async function loadReminderSettings(db: DB): Promise<ReminderSettings> {
  const { results } = await db
    .prepare(
      `SELECT key, value FROM settings WHERE key IN
       ('reminder_enabled', 'feishu_webhook_url', 'feishu_webhook_secret',
        'default_reminder_advance', 'quit_followup_enabled')`,
    )
    .all<{ key: string; value: string }>();
  const values = new Map(results.map(({ key, value }) => [key, value]));
  return {
    enabled: values.get("reminder_enabled") === "true",
    webhookUrl: values.get("feishu_webhook_url") ?? "",
    webhookSecret: values.get("feishu_webhook_secret") ?? "",
    defaultAdvance: Number(values.get("default_reminder_advance")) || 0,
    quitFollowupEnabled: values.get("quit_followup_enabled") === "true",
  };
}

export async function saveReminderSettings(
  db: DB,
  body: Record<string, unknown>,
  stamp: string,
): Promise<ReminderSettings> {
  const webhookUrl = text(body.webhookUrl, "").trim();
  const webhookSecret = text(body.webhookSecret, "").trim();
  const enabled = boolean(body.enabled);
  const quitFollowupEnabled =
    body.quitFollowupEnabled === undefined
      ? (await loadReminderSettings(db)).quitFollowupEnabled
      : boolean(body.quitFollowupEnabled);
  const defaultAdvance = reminderAdvance(body.defaultAdvance);
  if ((enabled || quitFollowupEnabled) && !webhookUrl)
    bad("开启提醒需填写飞书机器人 Webhook 地址");
  const values = {
    reminder_enabled: enabled,
    feishu_webhook_url: webhookUrl,
    feishu_webhook_secret: webhookSecret,
    default_reminder_advance: defaultAdvance,
    quit_followup_enabled: quitFollowupEnabled,
  };
  const upsert = db.prepare(
    `INSERT INTO settings(key, value, updated_at) VALUES(?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
  );
  await db.batch(
    Object.entries(values).map(([key, value]) =>
      upsert.bind(key, String(value), stamp),
    ),
  );
  return {
    enabled,
    webhookUrl,
    webhookSecret,
    defaultAdvance,
    quitFollowupEnabled,
  };
}

export async function sendTestReminder(
  db: DB,
  body: Record<string, unknown>,
  now: Date,
) {
  let webhookUrl = text(body.webhookUrl, "").trim();
  let webhookSecret = text(body.webhookSecret, "").trim();
  if (!webhookUrl) {
    const current = await loadReminderSettings(db);
    if (current.webhookUrl) {
      webhookUrl = current.webhookUrl;
      if (!webhookSecret) webhookSecret = current.webhookSecret;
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
  privateFields: string[] = [],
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
  const secrets = [webhookUrl, secret, title, text, ...privateFields];
  if (secret) {
    const timestamp = Math.floor(Date.now() / 1000);
    const sign = await generateFeishuSign(timestamp, secret);
    payload.timestamp = String(timestamp);
    payload.sign = sign;
    secrets.push(sign);
  }
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  }).catch((cause) => {
    throw new HttpError(502, "无法连接飞书服务，请稍后重试", "webhook_failed", {
      cause,
      secrets,
      reason: "request_failed",
    });
  });
  if (!res.ok) {
    throw new HttpError(
      400,
      `飞书服务响应错误 (HTTP ${res.status})`,
      "webhook_failed",
      { ...(await upstreamError(res, secrets)), reason: "http_error", secrets },
    );
  }
  const missingReceipt = "未收到飞书的成功回执，请检查 Webhook 地址";
  const { data: resData, raw } = await readUpstreamJson<{
    code?: unknown;
    StatusCode?: unknown;
  } | null>(res, 400, missingReceipt, "webhook_failed", secrets);
  const codes = [resData?.code, resData?.StatusCode].filter(
    (code) => code !== undefined,
  );
  const error = codes.find((code) => code !== 0);
  if (!codes.length || error !== undefined) {
    const upstreamCode =
      typeof error === "number" && Number.isSafeInteger(error)
        ? error
        : undefined;
    throw new HttpError(
      400,
      upstreamCode !== undefined
        ? `飞书推送失败 (${upstreamCode})，请检查机器人设置`
        : missingReceipt,
      "webhook_failed",
      {
        ...upstreamDetails(res, raw, secrets),
        upstreamCode,
        reason: !codes.length
          ? "missing_receipt"
          : upstreamCode === undefined
            ? "invalid_receipt"
            : "rejected",
      },
    );
  }
}

export function pendingReminderAt(task: Task, today: string) {
  if (
    task.shelvedAt ||
    !task.reminderTime ||
    task.done ||
    task.remindedAt ||
    taskPlacement(task, today) === "trash"
  )
    return NaN;
  return reminderAt(task);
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
        "SELECT * FROM tasks WHERE user_id=1 AND reminder_date>=? AND reminder_date<=? AND reminder_time!='' AND reminded_at='' AND done=0 AND deleted_at IS NULL AND shelved_at IS NULL",
      )
      .bind(currentDate, addDays(currentDate, 1))
      .all<Row>()
  ).results;
  const tasks = rows.map(taskFromRow);
  for (const task of tasks) {
    const due = pendingReminderAt(task, currentDate);
    if (!Number.isFinite(due) || now.getTime() < due) continue;

    // A terminated Worker cannot release its claim. Let a later tick recover it.
    const stamp = now.toISOString();
    const claimed = await db
      .prepare(
        `UPDATE tasks SET reminder_claimed_at=?
       WHERE id=? AND version=? AND reminded_at='' AND done=0 AND deleted_at IS NULL AND shelved_at IS NULL
         AND (reminder_claimed_at IS NULL OR reminder_claimed_at < ?)`,
      )
      .bind(
        stamp,
        task.id,
        task.version,
        new Date(now.getTime() - 5 * 60_000).toISOString(),
      )
      .run();
    if (!claimed.meta.changes) continue;

    const advanceText =
      (task.reminderAdvance || 0) > 0
        ? `提前 ${task.reminderAdvance} 分钟提醒`
        : "准时提醒";
    const lines = [
      `🎯 计划：${task.title}`,
      `⏰ 时间：${task.reminderDate} ${task.reminderTime} (${advanceText})`,
      `📌 类别：${PLAN_BUCKETS[task.bucket].name}`,
    ];
    if (task.notes) lines.push(`📝 备注：${task.notes}`);

    try {
      await sendFeishuNotification(
        settings.webhookUrl,
        settings.webhookSecret,
        "四格计划 · 提醒",
        lines.join("\n"),
        [task.title, task.notes],
      );
    } catch (error) {
      logger.error({
        event: "reminder.send_failed",
        taskId: task.id,
        ...httpErrorFields(error),
      });
      await db
        .prepare(
          "UPDATE tasks SET reminder_claimed_at=NULL WHERE id=? AND reminder_claimed_at=?",
        )
        .bind(task.id, stamp)
        .run();
      continue;
    }
    await db
      .prepare(
        `UPDATE tasks SET reminder_claimed_at=NULL,
         reminded_at=CASE WHEN reminder_date=? AND reminder_time=? AND reminder_advance=?
           AND done=0 AND deleted_at IS NULL AND shelved_at IS NULL THEN ? ELSE reminded_at END
       WHERE id=? AND reminder_claimed_at=?`,
      )
      .bind(
        task.reminderDate,
        task.reminderTime,
        task.reminderAdvance || 0,
        stamp,
        task.id,
        stamp,
      )
      .run();
  }
}

async function checkAndSendQuitFollowups(
  db: DB,
  now: Date,
  settings: ReminderSettings,
): Promise<void> {
  if (settings.quitFollowupEnabled !== true || !settings.webhookUrl.trim())
    return;
  await sendDueQuitFollowups(db, now.getTime(), () =>
    sendFeishuNotification(
      settings.webhookUrl,
      settings.webhookSecret,
      "四格计划 · 提醒",
      "你有一条待确认的戒烟回访",
    ),
  );
}

export async function sendScheduledReminders(db: DB, now: Date) {
  const settings = await loadReminderSettings(db);
  await Promise.all([
    checkAndSendReminders(db, now, settings),
    checkAndSendQuitFollowups(db, now, settings),
  ]);
}
