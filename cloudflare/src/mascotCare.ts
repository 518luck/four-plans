import { addDays, taskDeadline } from "../../shared/planDates.mjs";
import { listChatTools } from "./chatTools";
import { taskFromRow, type Row } from "./domain";

type DB = Pick<D1Database, "prepare">;

const topics = [
  {
    key: "sleep",
    pattern: /失眠|睡不着|睡不好|没睡好|睡得不好|睡不够|熬夜|早醒/,
    line: "最近几天常提到睡不好，今天休息得怎么样？",
  },
  {
    key: "stress",
    pattern: /焦虑|紧张|压力(很|好|太|有点)?大|喘不过气|担心/,
    line: "这几天好像有些挂心的事，想聊聊吗？",
  },
  {
    key: "tired",
    pattern: /好累|太累|很累|疲惫|疲倦|精疲力尽|没有?精力/,
    line: "最近几天常说累，今天想给自己留点空当吗？",
  },
  {
    key: "mood",
    pattern: /难过|低落|沮丧|烦躁|不开心|孤独/,
    line: "这几天心情好些了吗？想说的话，我在听。",
  },
  {
    key: "delay",
    pattern: /拖延|又没做|一直没开始|又推迟/,
    line: "最近有些事不容易开始，想一起找个小切口吗？",
  },
];

async function repeatedTopics(db: DB, today: string, personal: boolean) {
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
  if (
    !(await listChatTools(db)).some(
      (tool) => tool.name === "read_plans" && tool.mode === "on_demand",
    )
  )
    return;
  const ends = addDays(today, -3);
  const { results } = await db
    .prepare(
      `SELECT * FROM tasks WHERE user_id=1 AND done=0 AND deleted_at IS NULL
      AND recurring_id='' AND scheduled_date BETWEEN ? AND ?
      ORDER BY importance DESC, scheduled_date DESC, id LIMIT 100`,
    )
    .bind(addDays(today, -59), ends)
    .all<Row>();
  const task = results
    .map(taskFromRow)
    .find((item) => taskDeadline(item) <= ends);
  if (!task) return;
  const title =
    [...task.title].slice(0, 20).join("") +
    ([...task.title].length > 20 ? "…" : "");
  return {
    key: "plan",
    line: `「${title}」已经过期了，还想继续吗？可以一起重新安排。`,
  };
}

export async function careOpening(
  db: DB,
  today: string,
  personal: boolean,
  recent: string[],
  maxChars: number,
) {
  const key = "mascot_care";
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = ?")
    .bind(key)
    .first<string>("value");
  const seen: Record<string, string> = JSON.parse(value ?? "{}");
  if (seen.last === today) return;
  const candidates = [
    ...(await repeatedTopics(db, today, personal)),
    await delayedPlan(db, today),
  ];
  for (const item of candidates) {
    if (
      !item ||
      seen[item.key] > addDays(today, -7) ||
      recent.includes(item.line) ||
      [...item.line].length > maxChars
    )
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
