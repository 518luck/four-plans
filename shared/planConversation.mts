import type {
  Board,
  ConversationOpening,
  PlanOpening,
  Task,
} from "./contracts";
import {
  conversationPaces,
  defaultPersonality,
  personalityProfile,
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
  task: Task,
  personality = defaultPersonality,
) {
  return personalityProfile(personality)[kind].replace(
    /\{title\}|\{time\}/g,
    (token) => (token === "{title}" ? task.title : (task.reminderTime ?? "")),
  );
}

export interface SeenTopics {
  date: string;
  focus: boolean;
  taskIds: string[];
  smallTalkIds?: string[];
  lastOpeningAt?: number;
  pauseFraction?: number;
}

function within([min, max]: readonly [number, number], fraction: number) {
  return min + (max - min) * fraction;
}

export function sampleIdleTiming(pace: ConversationPace, random = Math.random) {
  return {
    waitMs: within(pace.idleSeconds, random()) * 1000,
    allowSmallTalk: random() < pace.smallTalkChance,
  };
}

export function rememberOpening(
  seen: SeenTopics,
  opening: ConversationOpening,
  now: number,
  pauseFraction = Math.random(),
): SeenTopics {
  const timing = { lastOpeningAt: now, pauseFraction };
  if (opening.kind === "smallTalk") {
    const earlier = (seen.smallTalkIds ?? []).filter(
      (id) => id !== opening.lineId,
    );
    return {
      ...seen,
      ...timing,
      smallTalkIds: [...earlier, opening.lineId],
    };
  }
  return {
    ...seen,
    ...timing,
    focus: seen.focus || opening.kind === "focus",
    taskIds: [...seen.taskIds, opening.taskId],
  };
}

export const smallTalkLines = [
  {
    id: "after-work",
    scene: "finished",
    title: "收工以后",
    text: "忙完一件事之后，你最喜欢怎么歇一会儿？",
  },
  {
    id: "last-check",
    scene: "finished",
    title: "打完最后一个勾",
    text: "打完最后一个勾的那一下，还挺解压的。",
  },
  {
    id: "soundtrack",
    scene: "finished",
    title: "收工的背景音乐",
    text: "要给收工这一刻配首背景音乐，你会选哪首？",
  },
  {
    id: "unwind",
    scene: "finished",
    title: "收工后的小休息",
    text: "接下来想出门转转，还是找个舒服的地方坐一会儿？",
  },
  {
    id: "song",
    scene: "any",
    title: "最近在听的歌",
    text: "最近有没有哪首歌，你听完还想再放一遍？",
  },
  {
    id: "snack",
    scene: "any",
    title: "歇一会儿",
    text: "要是手边现在能多一样东西，你会选一杯喝的，还是一点零食？",
  },
  {
    id: "small-joy",
    scene: "any",
    title: "顺心的小事",
    text: "今天有没有哪件小事，让你觉得「嗯，还不错」？",
  },
  {
    id: "quiet",
    scene: "any",
    title: "偷个闲",
    text: "我挺喜欢「偷个闲」这个说法。明明是歇一会儿，听起来像赚到了。",
  },
] as const;

export function smallTalkText(
  line: (typeof smallTalkLines)[number],
  personality = defaultPersonality,
) {
  return personalityProfile(personality).lines[line.id] ?? line.text;
}

export interface ConversationTopic {
  opening: ConversationOpening;
  title: string;
  text: string;
}

export function chooseOpening(
  board: Board,
  seen: SeenTopics,
  since: number,
  now: number,
  idle: { allowSmallTalk: boolean } | null,
  personality: MascotPersonalityId = defaultPersonality,
): ConversationTopic | null {
  const profile = personalityProfile(personality);
  const pace = conversationPaces[profile.pace];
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
    idle &&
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
      text: openingText(opening.kind, task, personality),
    };
  }

  if (
    !idle?.allowSmallTalk ||
    (seen.lastOpeningAt !== undefined &&
      now - seen.lastOpeningAt <
        within(pace.pauseMinutes, seen.pauseFraction ?? 0.5) * 60_000)
  )
    return null;
  const tasks = board.buckets.today;
  const used = seen.smallTalkIds ?? [];
  // A finished board can start a conversation about wrapping up once, then move on.
  const mentionedFinishing = smallTalkLines.some(
    (line) => line.scene === "finished" && used.includes(line.id),
  );
  const scene =
    tasks.length && tasks.every((task) => task.done) && !mentionedFinishing
      ? "finished"
      : "any";
  const choices = smallTalkLines.filter(
    (line) =>
      line.scene === scene &&
      (personality === defaultPersonality || profile.lines[line.id]),
  );
  const fresh = choices.filter((line) => !used.includes(line.id));
  const line = fresh.length
    ? fresh[Math.floor(Math.random() * fresh.length)]
    : choices.sort((a, b) => used.indexOf(a.id) - used.indexOf(b.id))[0];
  if (!line) return null;
  return {
    opening: { kind: "smallTalk", lineId: line.id, ...style },
    title: line.title,
    text: smallTalkText(line, personality),
  };
}
