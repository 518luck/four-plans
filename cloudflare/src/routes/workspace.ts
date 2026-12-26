import { Hono } from "hono";
import { input } from "../auth";
import { boolean } from "../domain";
import type { ApiEnv } from "../http";
import { loadLifeMap } from "../lifeMap";
import { readTasks } from "../tasks";
import { listTags } from "../tags";
import {
  generateRecurringTasks,
  listRecurringPlans,
  loadRecurringSchedule,
} from "../recurringTasks";
import { exportQuitState } from "../quit";

export const workspaceRoutes = new Hono<ApiEnv>();

workspaceRoutes.get("/settings/workspace-chat", async (c) => {
  const value = await c.var.db
    .prepare("SELECT value FROM settings WHERE key='workspace_chat_collapsed'")
    .first<string>("value");
  return c.json({ collapsed: value === null ? null : value === "true" });
});

workspaceRoutes.put("/settings/workspace-chat", async (c) => {
  const { db, stamp } = c.var;
  const body = await input(c.req.raw, ["collapsed"]);
  const collapsed = boolean(body.collapsed);
  await db
    .prepare(
      `INSERT INTO settings(key,value,updated_at) VALUES('workspace_chat_collapsed',?,?)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at`,
    )
    .bind(String(collapsed), stamp)
    .run();
  return c.json({ collapsed });
});

workspaceRoutes.get("/resources", async (c) => {
  const { db, stamp } = c.var;
  const result = await db
    .prepare("SELECT COUNT(*) AS count FROM sqlite_schema")
    .run();
  return c.json({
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
});

workspaceRoutes.get("/export", async (c) => {
  const { db, now, stamp } = c.var;
  await generateRecurringTasks(db, now);
  const schedule = await loadRecurringSchedule(db, now);
  const response = c.json({
    formatVersion: 2,
    exportedAt: stamp,
    tasks: (await readTasks(db)).filter((t) => !t.deletedAt),
    taskTags: await listTags(db, "plan"),
    lifeMap: await loadLifeMap(db),
    recurringPlans: await listRecurringPlans(db, schedule.date),
    quit: await exportQuitState(db, now),
  });
  response.headers.set(
    "Content-Disposition",
    'attachment; filename="four-plans.json"',
  );
  return response;
});
