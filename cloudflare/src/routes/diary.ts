import { Hono } from "hono";
import { type ApiEnv, positiveId } from "../http";
import { listMascotDiary, loadMascotDiary } from "../mascotDiary";
import {
  createPersonalDiary,
  diaryDate,
  listPersonalDiaryPage,
  listPersonalDiaryDates,
  loadPersonalDiary,
  saveMascotDiaryNote,
  savePersonalDiary,
} from "../diaryNotes";
import { text } from "../domain";
import { input } from "../auth";

export const diaryRoutes = new Hono<ApiEnv>();

diaryRoutes.get("/diary/dates", async (c) => {
  const { db, now } = c.var;
  return c.json(await listPersonalDiaryDates(db, now));
});

diaryRoutes.get("/diary/entries", async (c) => {
  const { db, now } = c.var;
  const query = new URL(c.req.url).searchParams;
  return c.json(await listPersonalDiaryPage(db, query, now));
});

diaryRoutes.post("/diary", async (c) => {
  const { db, now } = c.var;
  const body = await input(
    c.req.raw,
    ["content", "date", "requestId"],
    128 * 1024,
  );
  const date = diaryDate(text(body.date), now);
  return c.json(await createPersonalDiary(db, date, body), 201);
});

diaryRoutes.get("/diary/:id{[0-9]+}", async (c) => {
  const id = positiveId(c.req.param("id"), "日记");
  return c.json(await loadPersonalDiary(c.var.db, id));
});

diaryRoutes.put("/diary/:id{[0-9]+}", async (c) => {
  const { db, now } = c.var;
  const id = positiveId(c.req.param("id"), "日记");
  const body = await input(
    c.req.raw,
    ["content", "date", "version"],
    128 * 1024,
  );
  const date = diaryDate(text(body.date), now);
  return c.json(await savePersonalDiary(db, id, date, body));
});

diaryRoutes.get("/assistant/diary", async (c) => {
  const { db, now } = c.var;
  const month = c.req.query("month");
  if (month !== undefined) return c.json(await listMascotDiary(db, month, now));
  const date = diaryDate(c.req.query("date") ?? null, now);
  return c.json(await loadMascotDiary(db, date));
});

diaryRoutes.put("/assistant/diary", async (c) => {
  const { db, now } = c.var;
  const date = diaryDate(c.req.query("date") ?? null, now);
  const body = await input(c.req.raw, ["content", "version"], 128 * 1024);
  return c.json(await saveMascotDiaryNote(db, date, body));
});
