import { openingText, smallTalkTopic } from "../../shared/planConversation.mjs";
import {
  defaultPersonality,
  isPersonality,
  personalityTuning,
  type PersonalityOverrides,
} from "../../shared/mascotPersonalities.mjs";
import { beijingDate, reminderAt } from "../../shared/planDates.mjs";
import { bad, HttpError, taskPlacement, taskFromRow, type Row } from "./domain";
import { verifySmallTalk } from "./mascotSmallTalk";
import { loadRecurringSchedule } from "./recurringTasks";

type DB = Pick<D1Database, "prepare" | "batch">;
export interface ChatOpening {
  kind: "smallTalk" | "care" | "focus" | "reminder";
  title: string;
  text: string;
}

export function openingInstructions(opening: ChatOpening) {
  if (opening.kind === "care")
    return "你刚才主动关心了用户。顺着用户的回应聊，不催促。用户明确希望回顾或改期时再按需查找记录。";
  return opening.kind === "smallTalk"
    ? "这是你主动发起的闲聊。接住对方刚说的具体内容，按所选性格的节奏自然回应；对方主动求建议时再给建议。"
    : "用户正在接你刚刚发起的计划话题。顺着对方的意思回应，给出一个具体的下一步；对方想稍后再聊时就自然收住。";
}

export async function resolveOpening(
  db: DB,
  value: unknown,
  now: Date,
  overrides: PersonalityOverrides | undefined,
  sessionToken: string,
): Promise<ChatOpening> {
  if (!value || typeof value !== "object") return bad("无效的对话话题");
  const {
    kind,
    taskId,
    date,
    version,
    personality = defaultPersonality,
  } = value as Record<string, unknown>;
  if (kind === "smallTalk") {
    const verified = await verifySmallTalk(
      value as Record<string, unknown>,
      sessionToken,
    );
    const { title, text } = smallTalkTopic(verified);
    return { kind: verified.care ? "care" : kind, title, text };
  }
  if (!isPersonality(personality)) return bad("无效的开场性格");
  const tuning = personalityTuning(personality, overrides);
  if (
    (kind !== "focus" && kind !== "reminder") ||
    typeof taskId !== "string" ||
    typeof date !== "string" ||
    !Number.isSafeInteger(version)
  )
    return bad("无效的对话话题");
  const row = await db
    .prepare(
      "SELECT * FROM tasks WHERE user_id = 1 AND id = ? AND deleted_at IS NULL AND shelved_at IS NULL",
    )
    .bind(taskId)
    .first<Row>();
  const task = row && taskFromRow(row);
  const due = task && reminderAt(task);
  const recurringDate =
    kind === "focus" && task?.recurringId
      ? (await loadRecurringSchedule(db, now)).date
      : date;
  if (
    !task ||
    task.done ||
    task.version !== version ||
    date !== beijingDate(now) ||
    (kind === "focus" &&
      (task.importance <= 1 ||
        taskPlacement(task, date, recurringDate) !== "today")) ||
    (kind === "reminder" &&
      (taskPlacement(task, date) === "trash" ||
        !(due && due <= now.getTime() && beijingDate(new Date(due)) === date)))
  ) {
    throw new HttpError(
      409,
      "计划已更新。可以退出这个话题，再按当前计划提问。",
      "opening_changed",
    );
  }
  return {
    kind,
    title: task.title,
    text: openingText(kind, task, personality, tuning),
  };
}
