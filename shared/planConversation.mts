import type {
  Board,
  ConversationOpening,
  PlanOpening,
  Task,
} from "./contracts";
import {
  defaultPersonality,
  personalityTuning,
  type ConversationPace,
  type MascotPersonalityId,
} from "./mascotPersonalities.mts";

export function reminderAt(task: Task) {
  if (!task.reminderTime) return NaN;
  return (
    Date.parse(
      `${task.reminderDate || task.date}T${task.reminderTime}:00+08:00`,
    ) -
    (task.reminderAdvance ?? 0) * 60_000
  );
}

export function openingText(
  kind: PlanOpening["kind"],
  task: Pick<Task, "title" | "reminderTime">,
  personality = defaultPersonality,
  tuning = personalityTuning(personality),
) {
  return tuning[kind].replace(/\{title\}|\{time\}/g, (token) =>
    token === "{title}" ? task.title : (task.reminderTime ?? ""),
  );
}

export interface SeenTopics {
  date: string;
  focus: boolean;
  taskIds: string[];
  recentSmallTalk?: string[];
  mentionedFinishing?: boolean;
  lastOpeningAt?: number;
  pauseFraction?: number;
}

export function socialOpeningDelay(pace: ConversationPace, fraction: number) {
  const [min, max] = pace.pauseMinutes;
  return Math.round((min + (max - min) * fraction) * 60_000);
}

export function socialOpeningReady(
  pace: ConversationPace,
  seen: SeenTopics,
  now: number,
  afterInteraction = false,
) {
  const pause = socialOpeningDelay(
    pace,
    afterInteraction ? 0 : (seen.pauseFraction ?? 0.5),
  );
  return seen.lastOpeningAt === undefined || now - seen.lastOpeningAt >= pause;
}

export function rememberOpening(
  seen: SeenTopics,
  opening: ConversationOpening,
  now: number,
  pauseFraction = Math.random(),
): SeenTopics {
  const timing = { lastOpeningAt: now, pauseFraction };
  if (opening.kind === "smallTalk") {
    if (!("text" in opening)) return { ...seen, ...timing };
    return {
      ...seen,
      ...timing,
      recentSmallTalk: [...(seen.recentSmallTalk ?? []), opening.text].slice(
        -6,
      ),
      mentionedFinishing:
        seen.mentionedFinishing || opening.scene === "finished",
    };
  }
  if (opening.kind === "focus") return { ...seen, ...timing, focus: true };
  return { ...seen, ...timing, taskIds: [...seen.taskIds, opening.taskId] };
}

export interface ConversationTopic {
  opening: ConversationOpening;
  title: string;
  text: string;
}

export function welcomeTopic(
  personality = defaultPersonality,
  tuning = personalityTuning(personality),
): ConversationTopic {
  return {
    opening: {
      kind: "smallTalk",
      lineId: "welcome",
      ...(personality === defaultPersonality ? {} : { personality }),
    },
    title: "打个招呼",
    text: tuning.welcome,
  };
}

export const welcomeOpening = welcomeTopic();

export function scanReminderWindow(
  board: Board | null,
  seen: SeenTopics,
  since: number,
  now: number,
  canShow: boolean,
  personality = defaultPersonality,
  tuning = personalityTuning(personality),
) {
  if (!board || !canShow) return { topic: null, checkedThrough: since };
  const startOfDay = Date.parse(`${board.date}T00:00:00+08:00`);
  const dayWindowStart = Math.max(since, startOfDay - 1);
  const topic = chooseOpening(
    board,
    seen,
    dayWindowStart,
    now,
    false,
    personality,
    tuning,
  );
  // Keep the window until all due reminders in it have been shown.
  return { topic, checkedThrough: topic ? dayWindowStart : now };
}

export function chooseOpening(
  board: Board,
  seen: SeenTopics,
  since: number,
  now: number,
  allowFocus: boolean,
  personality: MascotPersonalityId = defaultPersonality,
  tuning = personalityTuning(personality),
): ConversationTopic | null {
  const style = personality === defaultPersonality ? {} : { personality };
  const available = (task: Task) =>
    !task.done &&
    !task.deletedAt &&
    !task.cancelledAt &&
    !seen.taskIds.includes(task.id);
  const reminder = [
    ...Object.values(board.buckets).flat(),
    ...board.carryovers,
  ].find((task) => {
    const due = reminderAt(task);
    return available(task) && since < due && due <= now;
  });
  const focus =
    allowFocus &&
    !seen.focus &&
    board.buckets.today.find((task) => task.priority && available(task));
  const task = reminder || focus;
  if (task) {
    const opening: PlanOpening = {
      ...style,
      kind: reminder ? "reminder" : "focus",
      taskId: task.id,
      version: task.version,
      date: board.date,
    };
    return {
      opening,
      title: task.title,
      text: openingText(opening.kind, task, personality, tuning),
    };
  }

  return null;
}
