import type {
  ChatSchedule,
  ScheduledChatInput,
  ScheduledTaskList,
} from "../../shared/contracts";
import { nextChatRun } from "../../shared/chatSchedule.mjs";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { input, randomToken } from "./auth";
import { bad, boolean, HttpError, parseDate, text } from "./domain";
import { requireLlmProvider } from "./llm";
import { getDiarySchedule } from "./scheduledTasks";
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

async function readTask(db: DB, request: Request): Promise<ScheduledChatInput> {
  const body = await input(
    request,
    [
      "name",
      "prompt",
      "schedule",
      "providerId",
      "model",
      "reasoningEffort",
      "notification",
      "newChat",
    ],
    64 * 1024,
  );
  const prompt = text(body.prompt).trim();
  if (!prompt || [...prompt].length > 4000)
    return bad("任务说明需为 1–4000 字");
  const name =
    text(body.name, "").trim() ||
    [...(prompt.split(/[\n。！？!?]/, 1)[0] || prompt)].slice(0, 24).join("");
  if ([...name].length > 80 || /[\r\n]/.test(name))
    return bad("任务名称最多 80 字，不可换行");
  const schedule = readSchedule(body.schedule);
  const notification =
    body.notification === undefined ? "important" : body.notification;
  if (
    notification !== "always" &&
    notification !== "important" &&
    notification !== "off"
  )
    return bad("请选择有效的通知方式");
  const newChat = body.newChat === undefined ? false : boolean(body.newChat);
  const providerId = text(body.providerId).trim();
  const model = text(body.model).trim();
  const provider = await requireLlmProvider(db, { providerId, model });
  const reasoningEffort = getReasoningOptions(
    provider.protocol,
    model,
  )?.levels.find((level) => level === body.reasoningEffort);
  if (body.reasoningEffort !== undefined && !reasoningEffort)
    return bad("当前模型不支持所选思考强度");
  return {
    name,
    prompt,
    schedule,
    notification,
    newChat,
    providerId,
    model,
    reasoningEffort,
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
    return Response.json(await collectChatNotices(db));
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
      const next = enabled ? upcoming(config.schedule, now) : null;
      const saved = await db
        .prepare(
          `UPDATE scheduled_chats SET config = ?, state = ?, next_run_at = ? WHERE id = ? AND ${idle}`,
        )
        .bind(
          JSON.stringify(config),
          enabled ? "active" : "paused",
          next,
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
