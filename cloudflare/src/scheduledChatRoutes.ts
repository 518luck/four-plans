import type {
  ChatSchedule,
  MascotDiarySettings,
  ScheduledChatInput,
  ScheduledTaskList,
} from "../../shared/contracts";
import { nextChatRun } from "../../shared/chatSchedule.mjs";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { input, randomToken } from "./auth";
import { bad, boolean, HttpError, parseDate, text } from "./domain";
import { requireLlmProvider } from "./llm";
import {
  collectDiaryNotices,
  getDiarySchedule,
  recentDiaryEntries,
  runDiaryTask,
  saveDiarySchedule,
} from "./scheduledTasks";
import {
  chatRunHistory,
  chatTask,
  collectChatNotices,
  listScheduledChats,
  requireScheduledChat,
  runScheduledChat,
} from "./scheduledChats";

type DB = Pick<D1Database, "prepare" | "batch">;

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

async function readModel(db: DB, body: Record<string, unknown>) {
  const providerId = text(body.providerId).trim();
  const model = text(body.model).trim();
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
    ...(await readModel(db, body)),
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
      (await readModel(db, body))),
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

export async function scheduledChatRoute(
  request: Request,
  db: DB,
  now: Date,
  url: URL,
) {
  const path = url.pathname.slice("/api/scheduled-tasks".length);
  const method = request.method;
  if (!path && method === "GET") {
    const [tasks, diary] = await Promise.all([
      listScheduledChats(db),
      getDiarySchedule(db, now),
    ]);
    return Response.json({ tasks, diary } satisfies ScheduledTaskList);
  }
  if (!path && method === "POST") {
    const config = await readTask(db, request);
    const id = randomToken(12);
    await db
      .prepare(
        `INSERT INTO scheduled_chats (id, config, state, next_run_at) VALUES (?, ?, 'active', ?)`,
      )
      .bind(id, JSON.stringify(config), upcoming(config.schedule, now))
      .run();
    return Response.json(chatTask(await requireScheduledChat(db, id)), {
      status: 201,
    });
  }
  if (path === "/notifications" && method === "POST") {
    await input(request, []);
    const [chat, diary] = await Promise.all([
      collectChatNotices(db),
      collectDiaryNotices(db),
    ]);
    return Response.json([...chat, ...diary]);
  }
  if (path === "/mascot-diary/entries" && method === "GET")
    return Response.json(await recentDiaryEntries(db, now));
  if (path === "/mascot-diary/run" && method === "POST") {
    await input(request, []);
    return Response.json(await runDiaryTask(db, now, "manual"));
  }
  if (path === "/mascot-diary") {
    if (method === "GET") return Response.json(await getDiarySchedule(db, now));
    if (method === "PUT") {
      const settings = await readDiaryTask(db, request);
      return Response.json(await saveDiarySchedule(db, now, settings));
    }
    if (method === "PATCH") {
      const enabled = boolean((await input(request, ["enabled"])).enabled);
      const { date, state, ...settings } = await getDiarySchedule(db, now);
      return Response.json(
        await saveDiarySchedule(db, now, { ...settings, enabled }),
      );
    }
  }

  const match = /^\/([a-f0-9]{24})(?:\/(runs|run))?$/.exec(path);
  if (match) {
    const [, id, action] = match;
    const row = await requireScheduledChat(db, id);
    if (action === "runs" && method === "GET")
      return Response.json(
        await chatRunHistory(db, id, url.searchParams.get("before")),
      );
    if (action === "run" && method === "POST") {
      await input(request, []);
      if (!(await runScheduledChat(db, row, now))) conflict();
      return Response.json(chatTask(await requireScheduledChat(db, id)));
    }
    const idle = `NOT EXISTS (SELECT 1 FROM scheduled_chat_runs WHERE task_id = ? AND status = 'running')`;
    if (!action && method === "DELETE") {
      const removed = await db
        .prepare(`DELETE FROM scheduled_chats WHERE id = ? AND ${idle}`)
        .bind(id, id)
        .run();
      if (!removed.meta.changes) conflict();
      return new Response(null, { status: 204 });
    }
    if (!action && (method === "PUT" || method === "PATCH")) {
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
      return Response.json(chatTask(await requireScheduledChat(db, id)));
    }
  }
  throw new HttpError(404, "接口不存在", "not_found");
}
