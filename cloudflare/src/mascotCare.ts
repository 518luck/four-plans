import { diaryTopics, planTopics } from "./careTopics";
import { loadRecurringSchedule } from "./recurringTasks";
import { PLAN_BUCKETS, type Task } from "../../shared/contracts";
import { addDays, beijingDate, taskDeadline } from "../../shared/planDates.mjs";
import { listChatTools } from "./chatTools";
import { taskFromRow, type Row } from "./domain";

type DB = Pick<D1Database, "prepare">;

async function repeatedTopics(
  db: DB,
  today: string,
  personal: boolean,
  topics: typeof diaryTopics,
) {
  if (!topics.length) return [];
  // Count days, not mentions. Only the fixed question can leave this function.
  const { results } = await db
    .prepare(
      `SELECT note_key AS day, content FROM mascot_notes WHERE note_key BETWEEN ?1 AND ?2
     ${personal ? "UNION ALL SELECT date AS day, content FROM personal_diary_entries WHERE date BETWEEN ?1 AND ?2" : ""}
     ORDER BY day DESC LIMIT 60`,
    )
    .bind(addDays(today, -13), today)
    .all<{ day: string; content: string }>();
  const days = topics.map(() => new Set<string>());
  for (const { day, content } of results) {
    for (const line of content.split(/[，。？！；\n]/)) {
      if (
        /不再|没有再|不怎么|不太|缓解了|好多了|没再|不焦虑|不紧张|不失眠|不担心/.test(
          line,
        )
      )
        continue;
      topics.forEach(({ pattern }, index) => {
        if (pattern.test(line)) days[index].add(day);
      });
    }
  }
  return topics.filter((_, index) => days[index].size >= 3);
}

async function delayedPlan(db: DB, today: string) {
  const ends = addDays(today, -3);
  const { results } = await db
    .prepare(
      `SELECT * FROM tasks WHERE user_id=1 AND done=0 AND deleted_at IS NULL AND shelved_at IS NULL
      AND recurring_id='' AND scheduled_date BETWEEN ? AND ?
      ORDER BY importance DESC, scheduled_date DESC, id LIMIT 100`,
    )
    .bind(addDays(today, -59), ends)
    .all<Row>();
  const task = results
    .map(taskFromRow)
    .find((item) => taskDeadline(item) <= ends);
  if (!task) return;
  return {
    key: "plan",
    line: planTopics.plan.line(shortTitle(task.title)),
  };
}

function shortTitle(title: string) {
  const chars = [...title];
  return chars.slice(0, 20).join("") + (chars.length > 20 ? "…" : "");
}

async function dueToday(db: DB, today: string) {
  const { results } = await db
    .prepare(
      `SELECT scheduled_date AS date,bucket,deadline FROM tasks WHERE user_id=1 AND done=0 AND deleted_at IS NULL AND shelved_at IS NULL AND recurring_id=''
    AND (deadline=?1 OR (deadline IS NULL AND scheduled_date BETWEEN ?2 AND ?1))`,
    )
    .bind(today, addDays(today, 1 - PLAN_BUCKETS.month.days))
    .all<Pick<Task, "bucket" | "date" | "deadline">>();
  if (results.filter((row) => taskDeadline(row) === today).length >= 5)
    return { key: "busy", line: planTopics.busy.line() };
}

async function missedCheckIns(db: DB, now: Date) {
  const { date } = await loadRecurringSchedule(db, now);
  const title = await db
    .prepare(
      `SELECT p.title FROM recurring_plans p JOIN recurring_occurrences o ON o.plan_id=p.id
    LEFT JOIN tasks t ON t.id=o.task_id AND t.deleted_at IS NULL
    WHERE p.user_id=1 AND p.status='active' AND p.start_date<=?1 AND p.end_date>=?2
      AND o.scheduled_date BETWEEN ?1 AND ?2
    GROUP BY p.id HAVING SUM(o.scheduled_date<?2)=3 AND MAX(COALESCE(t.done,0))=0
    ORDER BY p.id LIMIT 1`,
    )
    .bind(addDays(date, -3), date)
    .first<string>("title");
  if (title)
    return {
      key: "streak",
      line: planTopics.streak.line(shortTitle(title)),
    };
}

export async function careOpening(
  db: DB,
  now: Date,
  personal: boolean,
  recent: string[],
  maxChars: number,
) {
  const today = beijingDate(now);
  const key = "mascot_care";
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .bind(key)
    .first<string>("value");
  const seen: Record<string, string> = JSON.parse(value ?? "{}");
  if (seen.last === today) return;
  const tools = await listChatTools(db);
  const plans = tools.some(
    (t) => t.name === "read_plans" && t.mode === "on_demand",
  );
  const active = new Set(
    tools
      .filter(
        (t) =>
          t.care && t.mode === "auto" && (t.care.source !== "plan" || plans),
      )
      .map((t) => t.name),
  );
  const enabled = (topic: string) =>
    active.has("care_" + topic) && !(seen[topic] > addDays(today, -7));
  const candidates = await repeatedTopics(
    db,
    today,
    personal,
    diaryTopics.filter((t) => enabled(t.key)),
  );
  const planChecks = [
    () => enabled("busy") && dueToday(db, today),
    () => enabled("streak") && missedCheckIns(db, now),
    () => enabled("plan") && delayedPlan(db, today),
  ];
  for (const check of [
    ...candidates.map((item) => () => item),
    ...planChecks,
  ]) {
    const item = await check();
    if (!item || recent.includes(item.line) || [...item.line].length > maxChars)
      continue;
    const saved = await db
      .prepare(
        `INSERT INTO settings(key,value,updated_at) VALUES(?,?,CURRENT_TIMESTAMP)
       ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at
       WHERE json_extract(settings.value,'$.last') <> ?`,
      )
      .bind(
        key,
        JSON.stringify({ ...seen, last: today, [item.key]: today }),
        today,
      )
      .run();
    if (saved.meta.changes) return item.line;
    break;
  }
}
