import { Hono } from "hono";
import type { ApiEnv } from "../http";
import { beijingDate } from "../../../shared/planDates.mjs";
import { bad, parseDate, statistics, dayDetail } from "../domain";
import { loadBoard } from "../board";
import { readTasks } from "../tasks";
import {
  generateRecurringTasks,
  loadRecurringSchedule,
} from "../recurringTasks";

export const boardRoutes = new Hono<ApiEnv>();

boardRoutes.get("/board", async (c) => {
  const { db, now } = c.var;
  const query = new URL(c.req.url).searchParams;
  return c.json(await loadBoard(db, now, query));
});

boardRoutes.get("/statistics", async (c) => {
  const { db, now } = c.var;
  const value = c.req.query("year");
  let year = 0;
  if (value !== undefined) {
    year = Number(value);
    if (
      !/^\d{1,4}$/.test(value) ||
      year < 1 ||
      year > Number(beijingDate(now).slice(0, 4))
    )
      bad("请选择有效年份");
  }
  await generateRecurringTasks(db, now);
  return c.json(statistics(await readTasks(db), now, year));
});

boardRoutes.get("/statistics/day", async (c) => {
  const { db, now } = c.var;
  const calendarDate = beijingDate(now);
  const date = c.req.query("date") || calendarDate;
  parseDate(date);
  await generateRecurringTasks(db, now);
  const tasks = await readTasks(db);
  const recurringDate =
    date === calendarDate ? (await loadRecurringSchedule(db, now)).date : date;
  return c.json(dayDetail(tasks, date, recurringDate));
});
