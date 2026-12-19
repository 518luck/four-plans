import { Hono } from "hono";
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
