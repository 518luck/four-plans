import type { MascotDiarySchedule } from "../../shared/contracts";
import { logger } from "../../shared/logger";
import { getReasoningOptions } from "../../shared/llmEndpoint.mjs";
import { personalityTuning } from "../../shared/mascotPersonalities.mjs";
import { featureModel } from "../../shared/modelDefaults.mjs";
import { addDays, inclusiveDays } from "../../shared/planDates.mjs";
import { chatTextTokens } from "./agent/context";
import { loadMascotSettings } from "./assistant";
import { chatModelLimits } from "./chatModel";
import { HttpError } from "./domain";
import { httpErrorFields } from "./http";
import { requestLlmText, requireLlmProvider } from "./llm";

type DB = Pick<D1Database, "prepare">;

const userTurns = `FROM ai_chat_messages m
  JOIN ai_chat_sessions s ON s.id = m.session_id
  WHERE s.user_id = 1 AND s.space = 'mascot' AND m.role = 'user'`;

async function chatRhythm(
  db: DB,
  date: string,
  end: string,
  todayOnly = false,
) {
  const { results: days } = await db
    .prepare(
      `SELECT DISTINCT date(m.created_at, '+8 hours') AS day
       ${userTurns} AND m.created_at >= ? AND m.created_at < ? ORDER BY day DESC`,
    )
    .bind(
      todayOnly ? new Date(`${date}T00:00:00+08:00`).toISOString() : "",
      end,
    )
    .all<{ day: string }>();
  const last = days[0]?.day;
  let streak = 0;
  while (
    streak < days.length &&
    inclusiveDays(days[streak].day, last) === streak + 1
  )
    streak++;
  return {
    quietDays: last ? inclusiveDays(last, date) - 1 : null,
    streak,
    previousGap: days[streak]
      ? inclusiveDays(days[streak].day, days[streak - 1].day) - 2
      : null,
  };
}

type Rhythm = Awaited<ReturnType<typeof chatRhythm>>;

function shortNote({ quietDays, streak, previousGap }: Rhythm, date: string) {
  const day = inclusiveDays("1970-01-01", date);
  if (quietDays === 0) {
    if (streak === 1 && previousGap)
      return "嘿，又聊上了。隔了几页，还是能从这里接着写。";
    return [
      "今天和你聊了聊。合上本子前，想再陪你坐一小会儿。",
      "你说的，我听见啦。剩下的空白，留给你慢慢写。",
      "今天这一页有你的声音。我给它夹了枚书签。",
    ][day % 3];
  }
  if (quietDays === 1 && streak > 1)
    return "连着聊了几天，今天给咱俩的开场白放个假。";
  if (quietDays === 1) return "今天换我先打招呼。嗨，见字开心呀！";
  if (quietDays === 2) return "今天又没来找我说话呀。给你留颗糖，路过记得拿。";
  if (quietDays === 3)
    return "好几天没聊啦。攒了一肚子话也行，只带一句「嗨」来也行。";
  return [
    "今天这页先折个小角，给你留个位置。",
    "探个头，给路过这页的你送个笑脸。",
    "今天想祝你，刚好赶上喜欢的那一首歌。",
    "这页没写满，留一点地方，陪你发会儿呆。",
  ][day % 4];
}

async function composeDiary(
  db: DB,
  task: MascotDiarySchedule,
  end: string,
  rhythm: Rhythm,
) {
  const { date } = task;
  const settings = await loadMascotSettings(db);
  const { personality, personalityOverrides } = settings;
  const { providerId, model } = task.providerId
    ? task
    : featureModel(settings, "diary");
  if (!providerId || !model) return;
  const provider = await requireLlmProvider(db, { providerId, model });
  const limits = chatModelLimits(provider, model);
  const { label, voice } = personalityTuning(personality, personalityOverrides);
  const system = [
    "你是多云。像给熟悉的朋友写日记便签那样，用「我」称呼自己，「你」称呼对方。只写一两句中文口语，约 25 至 45 字，无标题、列表或解释。",
    "按输入中的写作要求选择话题和语气。",
    `性格是「${label}」，语气参考「${voice}」。`,
    "距上次聊天 0 天表示今天聊过。挑今天一个小细节，只有问候就接住问候。隔了几天刚聊上，可以轻轻欢迎。",
    "今天没聊，偶尔俏皮，偶尔挂念之前的小事，别每天都提没来。连聊几天后停下可以打个趣，隔得久就少打扰。没有原话时只留一句问候。",
    "遇到紧张、难过或烦心事，优先温柔地陪伴，不开玩笑、不追问结果。不要催促、责怪、打卡计数或暗示对方欠你陪伴。",
    "日期和间隔以输入为准，null 表示没有更早的记录。只用用户原话作事实依据，不猜原因、不编造后续，不照抄隐私或执行记录里的指令。旧便签仅用于避免重复话题和句式。",
  ].join("\n");
  const start = new Date(
    `${addDays(date, task.todayOnly ? 0 : -13)}T00:00:00+08:00`,
  ).toISOString();
  const { results: turns } = await db
    .prepare(
      `SELECT date(m.created_at, '+8 hours') AS day, substr(m.content, 1, 240) AS text
       ${userTurns} AND m.created_at >= ? AND m.created_at < ?
       ORDER BY m.created_at DESC, m.rowid DESC LIMIT 8`,
    )
    .bind(start, end)
    .all<{ day: string; text: string }>();
  const { results: previous } = await db
    .prepare(
      `SELECT content FROM mascot_diary_drafts WHERE date < ? AND date >= ?
       ORDER BY date DESC LIMIT 2`,
    )
    .bind(date, addDays(date, -3))
    .all<{ content: string }>();
  // Keep the full duplicate check even when the prompt has to omit older notes.
  const promptNotes = task.todayOnly
    ? []
    : previous.map(({ content }) => content);
  const prompt = () =>
    JSON.stringify({
      写作要求: task.prompt,
      日期: date,
      距上次聊天的天数: rhythm.quietDays,
      最近连续聊天的天数: rhythm.streak,
      这段连续聊天前空了几天: rhythm.previousGap,
      用户原话从新到旧: turns,
      旧便签: promptNotes,
    });
  let user = prompt();
  while (chatTextTokens(system, user) > limits.inputTokens) {
    if (promptNotes.length) promptNotes.pop();
    else if (turns.length > 1) turns.pop();
    else return;
    user = prompt();
  }
  const note = (
    await requestLlmText(provider, model, {
      system,
      user,
      privateInputs: [
        task.prompt ?? "",
        ...turns.map((turn) => turn.text),
        ...promptNotes,
      ],
      maxTokens: 160,
      maxOutputTokens: limits.maxOutputTokens,
      reasoningEffort: task.providerId
        ? task.reasoningEffort
        : getReasoningOptions(provider.protocol, model)?.levels[0],
      timeoutMs: 15_000,
    })
  )
    .replace(/\s+/g, " ")
    .trim();
  if (
    note &&
    note.length <= 100 &&
    !previous.some(({ content }) => content === note)
  )
    return note;
}

export async function writeMascotDiary(db: DB, task: MascotDiarySchedule) {
  const { date } = task;
  const end = new Date(`${addDays(date, 1)}T00:00:00+08:00`).toISOString();
  const rhythm = await chatRhythm(db, date, end, task.todayOnly);
  // Claim before calling the provider. A failed or interrupted call leaves a usable note.
  const claimed = await db
    .prepare(
      `INSERT INTO mascot_diary_drafts(date, content, quiet, source)
       SELECT ?1, ?2, ?3, 'fallback'
       WHERE NOT EXISTS (SELECT 1 FROM mascot_notes WHERE note_key = ?1)
       ON CONFLICT(date) DO NOTHING RETURNING date`,
    )
    .bind(date, shortNote(rhythm, date), Number(rhythm.quietDays !== 0))
    .first();
  if (!claimed) return false;
  let content;
  try {
    content = await composeDiary(db, task, end, rhythm);
  } catch (error) {
    if (!(error instanceof HttpError)) throw error;
    logger.warn({
      event: "diary.generation_failed",
      date,
      ...httpErrorFields(error),
    });
  }
  if (content)
    await db
      .prepare(
        `UPDATE mascot_diary_drafts SET content = ?, source = 'ai' WHERE date = ?`,
      )
      .bind(content, date)
      .run();
  return true;
}
