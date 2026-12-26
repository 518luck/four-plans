import { Hono } from "hono";
import type { ApiEnv, DB } from "../http";
import type {
  ChatSchedule,
  MascotDiarySettings,
  ScheduledChatInput,
  ScheduledTaskList,
} from "../../../shared/contracts";
import { nextChatRun } from "../../../shared/chatSchedule.mjs";
import { getReasoningOptions } from "../../../shared/llmEndpoint.mjs";
import { input, randomToken } from "../auth";
import { bad, boolean, HttpError, parseDate, text } from "../domain";
import { requireLlmProvider } from "../llm";
import {
  collectDiaryNotices,
  getDiarySchedule,
  recentDiaryEntries,
  runDiaryTask,
  saveDiarySchedule,
} from "../scheduledTasks";
import {
  chatRunHistory,
  chatTask,
  collectChatNotices,
  listScheduledChats,
  requireScheduledChat,
  runScheduledChat,
  scheduledDefault,
} from "../scheduledChats";

function readSchedule(value: unknown): ChatSchedule {
  if (!value || typeof value !== "object") return bad("请选择重复方式和时间");
  const { repeat, time, date, weekdays, day } = value as Record<
    string,
    unknown
  >;
  if (typeof time !== "string" || !/^([01]\d|2[0-3]):[0-5]\d$/.test(time))
    return bad("请选择有效的执行时间");
  switch (repeat) {
    case "once": {
      const selected = text(date);
      parseDate(selected);
      return { repeat, time, date: selected };
    }
    case "daily":
    case "weekdays":
      return { repeat, time };
    case "weekly":
      if (
        !Array.isArray(weekdays) ||
        !weekdays.length ||
        weekdays.length > 7 ||
        !weekdays.every((n) => Number.isInteger(n) && n >= 1 && n <= 7)
      )
        return bad("请至少选择一周中的一天");
      return { repeat, time, weekdays: [...new Set<number>(weekdays)].sort() };
    case "monthly":
      if (
        typeof day !== "number" ||
        !Number.isInteger(day) ||
        day < 1 ||
        day > 31
      )
        return bad("请选择每月的 1 至 31 日");
      return { repeat, time, day };
    default:
      return bad("请选择有效的重复方式");
  }
}

function readInstructions(body: Record<string, unknown>) {
  const prompt = text(body.prompt).trim();
  if (!prompt || [...prompt].length > 4000)
    return bad("任务说明需为 1–4000 字");
  const name =
    text(body.name, "").trim() ||
    [...(prompt.split(/[\n。！？!?]/, 1)[0] || prompt)].slice(0, 24).join("");
  if ([...name].length > 80 || /[\r\n]/.test(name))
    return bad("任务名称最多 80 字，不可换行");
  return { name, prompt };
}

function readNotification(
  body: Record<string, unknown>,
): ScheduledChatInput["notification"] {
  const notification =
    body.notification === undefined ? "important" : body.notification;
  if (
    notification !== "always" &&
    notification !== "important" &&
    notification !== "off"
  )
    return bad("请选择有效的通知方式");
  return notification;
}

async function readModel(
  db: DB,
  body: Record<string, unknown>,
  feature: "scheduled" | "diary",
) {
  const providerId = text(body.providerId).trim();
  const model = text(body.model).trim();
  if (feature === "scheduled" && !providerId && !model) {
    if (body.reasoningEffort !== undefined)
      return bad("指定思考强度时，请同时选择模型");
    const binding = await scheduledDefault(db);
    if (!binding.providerId || !binding.model)
      return bad("请在「个人设置 → 模型供应商 → 默认模型」中设置定时聊天模型");
    await requireLlmProvider(db, binding);
    return { providerId, model };
  }
  const provider = await requireLlmProvider(db, { providerId, model });
  const reasoningEffort = getReasoningOptions(
    provider.protocol,
    model,
  )?.levels.find((level) => level === body.reasoningEffort);
  if (body.reasoningEffort !== undefined && !reasoningEffort)
    return bad("当前模型不支持所选思考强度");
  return { providerId, model, reasoningEffort };
}

const taskFields = [
  "name",
  "prompt",
  "notification",
  "providerId",
  "model",
  "reasoningEffort",
];

async function readTask(db: DB, request: Request): Promise<ScheduledChatInput> {
  const body = await input(
    request,
    [...taskFields, "schedule", "newChat"],
    64 * 1024,
  );
  return {
    ...readInstructions(body),
    schedule: readSchedule(body.schedule),
    notification: readNotification(body),
    newChat: body.newChat === undefined ? false : boolean(body.newChat),
    ...(await readModel(db, body, "scheduled")),
  };
}

async function readDiaryTask(
  db: DB,
  request: Request,
): Promise<MascotDiarySettings> {
  const body = await input(
    request,
    [...taskFields, "enabled", "time", "rule", "todayOnly"],
    64 * 1024,
  );
  const pattern = body.rule === undefined ? { repeat: "daily" } : body.rule;
  if (!pattern || typeof pattern !== "object") return bad("请选择重复方式");
  const { time, ...rule } = readSchedule({ ...pattern, time: body.time });
  return {
    enabled: boolean(body.enabled),
    time,
    rule: body.rule === undefined ? undefined : rule,
    ...((body.prompt !== undefined || body.name !== undefined) &&
      readInstructions(body)),
    notification:
      body.notification === undefined ? undefined : readNotification(body),
    todayOnly:
      body.todayOnly === undefined ? undefined : boolean(body.todayOnly),
    ...((body.providerId !== undefined ||
      body.model !== undefined ||
      body.reasoningEffort !== undefined) &&
      (await readModel(db, body, "diary"))),
  };
}

function upcoming(schedule: ChatSchedule, now: Date) {
  return nextChatRun(schedule, now) ?? bad("请选择未来的运行时间");
}

function conflict(): never {
  throw new HttpError(
    409,
    "任务正在运行或已发生变化，请刷新后重试",
    "conflict",
  );
}

export const scheduledTaskRoutes = new Hono<ApiEnv>();

scheduledTaskRoutes.get("/", async (c) => {
  const { db, now } = c.var;
  const [tasks, diary] = await Promise.all([
    listScheduledChats(db),
    getDiarySchedule(db, now),
  ]);
  return c.json({ tasks, diary } satisfies ScheduledTaskList);
});

scheduledTaskRoutes.post("/", async (c) => {
  const { db, now } = c.var;
  const config = await readTask(db, c.req.raw);
  const id = randomToken(12);
  await db
    .prepare(
      `INSERT INTO scheduled_chats (id, config, state, next_run_at) VALUES (?, ?, 'active', ?)`,
    )
    .bind(id, JSON.stringify(config), upcoming(config.schedule, now))
    .run();
  return c.json(chatTask(await requireScheduledChat(db, id)), 201);
});

scheduledTaskRoutes.post("/notifications", async (c) => {
  const { db } = c.var;
  await input(c.req.raw, []);
  const [chat, diary] = await Promise.all([
    collectChatNotices(db),
    collectDiaryNotices(db),
  ]);
  return c.json([...chat, ...diary]);
});

scheduledTaskRoutes.get("/mascot-diary/entries", async (c) => {
  const { db, now } = c.var;
  return c.json(await recentDiaryEntries(db, now));
});

scheduledTaskRoutes.post("/mascot-diary/run", async (c) => {
  const { db, now } = c.var;
  await input(c.req.raw, []);
  return c.json(await runDiaryTask(db, now, "manual"));
});

scheduledTaskRoutes.get("/mascot-diary", async (c) => {
  const { db, now } = c.var;
  return c.json(await getDiarySchedule(db, now));
});

scheduledTaskRoutes.put("/mascot-diary", async (c) => {
  const { db, now } = c.var;
  const settings = await readDiaryTask(db, c.req.raw);
  return c.json(await saveDiarySchedule(db, now, settings));
});

scheduledTaskRoutes.patch("/mascot-diary", async (c) => {
  const { db, now } = c.var;
  const enabled = boolean((await input(c.req.raw, ["enabled"])).enabled);
  const { date, state, ...settings } = await getDiarySchedule(db, now);
  return c.json(await saveDiarySchedule(db, now, { ...settings, enabled }));
});

scheduledTaskRoutes.get("/:id{[a-f0-9]{24}}/runs", async (c) => {
  const { db } = c.var;
  const id = c.req.param("id");
  await requireScheduledChat(db, id);
  return c.json(await chatRunHistory(db, id, c.req.query("before") ?? null));
});

scheduledTaskRoutes.post("/:id{[a-f0-9]{24}}/run", async (c) => {
  const { db, now } = c.var;
  const id = c.req.param("id");
  const row = await requireScheduledChat(db, id);
  await input(c.req.raw, []);
  if (!(await runScheduledChat(db, row, now, c.env.CHAT_RUNS))) conflict();
  return c.json(chatTask(await requireScheduledChat(db, id)));
});

const idle = `NOT EXISTS (SELECT 1 FROM scheduled_chat_runs WHERE task_id = ? AND status = 'running')`;

scheduledTaskRoutes.delete("/:id{[a-f0-9]{24}}", async (c) => {
  const { db } = c.var;
  const id = c.req.param("id");
  await requireScheduledChat(db, id);
  const removed = await db
    .prepare(`DELETE FROM scheduled_chats WHERE id = ? AND ${idle}`)
    .bind(id, id)
    .run();
  if (!removed.meta.changes) conflict();
  return c.body(null, 204);
});

scheduledTaskRoutes.on(["PUT", "PATCH"], "/:id{[a-f0-9]{24}}", async (c) => {
  const { db, now } = c.var;
  const request = c.req.raw;
  const id = c.req.param("id");
  const row = await requireScheduledChat(db, id);
  const method = request.method;
  const config: ScheduledChatInput =
    method === "PUT" ? await readTask(db, request) : JSON.parse(row.config);
  const enabled =
    method === "PATCH"
      ? boolean((await input(request, ["enabled"])).enabled)
      : row.state !== "paused";
  const next =
    method === "PUT" || enabled ? upcoming(config.schedule, now) : null;
  const saved = await db
    .prepare(
      `UPDATE scheduled_chats SET config = ?, state = ?, next_run_at = ? WHERE id = ? AND ${idle}`,
    )
    .bind(
      JSON.stringify(config),
      enabled ? "active" : "paused",
      enabled ? next : null,
      id,
      id,
    )
    .run();
  if (!saved.meta.changes) conflict();
  return c.json(chatTask(await requireScheduledChat(db, id)));
});
