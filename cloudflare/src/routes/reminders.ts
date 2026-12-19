import { Hono } from "hono";
import type { ApiEnv } from "../http";
import {
  loadReminderSettings,
  saveReminderSettings,
  sendTestReminder,
} from "../reminders";
import { input } from "../auth";

export const reminderRoutes = new Hono<ApiEnv>();

reminderRoutes.get("/", async (c) =>
  c.json(await loadReminderSettings(c.var.db)),
);

reminderRoutes.put("/", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, [
    "enabled",
    "webhookUrl",
    "webhookSecret",
    "defaultAdvance",
    "quitFollowupEnabled",
  ]);
  return c.json(await saveReminderSettings(db, body, stamp));
});

reminderRoutes.post("/test", async (c) => {
  const { db, now } = c.var;
  const body = await input(c.req.raw, ["webhookUrl", "webhookSecret"]);
  await sendTestReminder(db, body, now);
  return c.json({
    status: "ok",
    message: "测试提醒已发送，请检查飞书群聊或单聊消息",
  });
});
