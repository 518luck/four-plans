import { errorFields, logger } from "../../shared/logger.ts";
import type {
  BoopFace,
  BoopFaceAction,
  BoopFaceWaitingOptions,
  BoopFaceDeprecatedAction,
  BoopFaceActionStateDetail,
} from "boopface";

export type ExpressionAction = Exclude<
  BoopFaceAction,
  BoopFaceDeprecatedAction | "waiting"
>;
export type FeedbackScene = "affirm" | "success" | "failure" | "wary";
export const sceneLabels = {
  greet: "打招呼",
  task_done: "完成计划",
  affirm: "收到回复",
  success: "戒烟记录成功",
  failure: "操作失败",
  wary: "戒烟提醒",
  waiting: "等待回复",
  input: "正在输入",
  listening: "语音听写",
  speaking: "语音朗读",
};
export type Scene = keyof typeof sceneLabels;

const defaultActions: Record<Scene, ExpressionAction[]> = {
  greet: [
    "wink",
    "love",
    "bounce",
    "smug-bounce",
    "bow",
    "smug",
    "surprise",
    "random",
    "bored",
  ],
  task_done: ["success", "smug-bounce", "bounce", "wink", "smug"],
  affirm: ["affirm"],
  success: ["success"],
  failure: ["failure", "shake", "refuse", "dizzy", "angry"],
  wary: ["wary"],
  waiting: [
    "waiting-bloom",
    "waiting-cross",
    "waiting-wave",
    "waiting-spin",
    "waiting-wrap",
    "shape-wait",
    "inspect",
    "observe",
    "think",
    "ponder",
  ],
  input: ["input"],
  listening: ["listening"],
  speaking: ["speaking"],
};

export type Expression = {
  value: ExpressionAction;
  label: string;
  kind: "hold" | "repeat" | "activity" | "idle" | "sleep" | "wake";
  initial: number;
  baseMs: number;
  min: number;
  detail?: string;
};

// baseMs excludes the configured hold for poses and measures a full round for gestures.
function hold(
  value: ExpressionAction,
  label: string,
  detail: string,
  initial: number,
  baseMs: number,
  min = 0.5,
): Expression {
  return { value, label, detail, kind: "hold", initial, baseMs, min };
}
function gesture(
  value: ExpressionAction,
  label: string,
  baseMs: number,
  initial = 1,
): Expression {
  return { value, label, kind: "repeat", initial, baseMs, min: 1 };
}
function activity(
  value: ExpressionAction,
  label: string,
  baseMs: number,
): Expression {
  return { value, label, kind: "activity", initial: 0, baseMs, min: 0 };
}

export const expressionGroups: { label: string; items: Expression[] }[] = [
  {
    label: "喜悦与问候",
    items: [
      hold("success", "开心庆祝", "笑眼", 4, 1240),
      hold("love", "爱心", "心形", 5, 910),
      hold("smug-bounce", "得意弹跳", "得意笑眼", 4, 620, 1.5),
      gesture("wink", "挤眼", 2200, 2),
      gesture("bounce", "弹跳", 4400),
      hold("bow", "鞠躬", "低头", 1.5, 1806),
      gesture("smug", "得意", 4800),
      gesture("random", "随机转眼", 2270),
    ],
  },
  {
    label: "回应与情绪",
    items: [
      gesture("affirm", "点头肯定", 1360, 2),
      hold("failure", "沮丧", "低头", 3, 2000),
      hold("wary", "警惕", "警惕眼神", 4, 1147, 2),
      gesture("surprise", "惊讶", 1770),
      gesture("angry", "生气", 1980),
      gesture("refuse", "拒绝", 1840),
      gesture("shake", "摇头", 1400),
      gesture("dizzy", "眩晕", 3000),
    ],
  },
  {
    label: "思考与观察",
    items: [
      gesture("think", "思考", 4900),
      gesture("ponder", "沉思", 4400),
      gesture("inspect", "审视", 6880),
      gesture("observe", "观察", 3960),
    ],
  },
  {
    label: "等待回复",
    items: [
      activity("waiting-bloom", "花朵", 4140),
      activity("waiting-spin", "旋转", 3320),
      activity("waiting-wrap", "环绕", 2520),
      activity("waiting-wave", "波浪", 3420),
      activity("waiting-cross", "十字", 4140),
      activity("shape-wait", "方圆变换", 6060),
    ],
  },
  {
    label: "对话",
    items: [
      activity("input", "输入光标", 4200),
      activity("listening", "倾听", 3140),
      activity("speaking", "说话", 3500),
    ],
  },
  {
    label: "日常",
    items: [
      gesture("bored", "无聊", 3920),
      {
        value: "idle",
        label: "待机",
        kind: "idle",
        min: 0,
        initial: 0,
        baseMs: 4500,
      },
      {
        value: "sleep",
        label: "睡觉",
        kind: "sleep",
        min: 30,
        initial: 120,
        baseMs: 4200,
      },
      {
        value: "wake",
        label: "醒来",
        kind: "wake",
        min: 0,
        initial: 0,
        baseMs: 4600,
      },
    ],
  },
];
export const expressions = expressionGroups.flatMap((group) => group.items);
export type ExpressionSettings = Partial<Record<ExpressionAction, number>>;
export type ExpressionRule = { enabled: boolean; scenes: Scene[] };
export type ExpressionRules = Partial<Record<ExpressionAction, ExpressionRule>>;

export function expressionRange(item: Expression) {
  switch (item.kind) {
    case "hold":
      return { min: item.min, max: 10, step: 0.5 };
    case "repeat":
      return { min: 1, max: 3, step: 1 };
    case "activity":
      return { min: 0, max: 30, step: 1 };
    case "sleep":
      return { min: 30, max: 600, step: 30 };
    default:
      return null;
  }
}

const scenes = Object.keys(sceneLabels) as Scene[];
export function sceneOptions(item: Expression): Scene[] {
  if (item.kind === "activity")
    return ["waiting", "input", "listening", "speaking"];
  if (item.kind === "repeat" || item.kind === "hold")
    return scenes.filter(
      (scene) =>
        scene !== "input" && scene !== "listening" && scene !== "speaking",
    );
  return [];
}

export function defaultRule(action: ExpressionAction): ExpressionRule {
  return {
    enabled: true,
    scenes: scenes.filter((scene) => defaultActions[scene].includes(action)),
  };
}

export function actionsForScene(scene: Scene, rules: ExpressionRules) {
  const defaults = defaultActions[scene];
  const actions = defaults.filter(
    (action) =>
      !rules[action] ||
      (rules[action].enabled && rules[action].scenes.includes(scene)),
  );
  for (const { value } of expressions) {
    const rule = rules[value];
    if (
      rule?.enabled &&
      rule.scenes.includes(scene) &&
      !defaults.includes(value)
    )
      actions.push(value);
  }
  return actions;
}

function parse(saved: string | null) {
  try {
    return saved ? JSON.parse(saved) : null;
  } catch (error) {
    logger.warn({ event: "mascot.expressions_invalid", ...errorFields(error) });
    return null;
  }
}
export function readExpressions(saved: string | null): ExpressionSettings {
  const settings: ExpressionSettings = {};
  const values = parse(saved);
  for (const item of expressions) {
    const value = values?.[item.value];
    const range = expressionRange(item);
    if (
      range &&
      typeof value === "number" &&
      value >= range.min &&
      value <= range.max &&
      value % range.step === 0
    )
      settings[item.value] = value;
  }
  return settings;
}

export function readExpressionRules(saved: string | null): ExpressionRules {
  const rules: ExpressionRules = {};
  const values = parse(saved);
  for (const item of expressions) {
    const rule = values?.[item.value];
    if (typeof rule?.enabled !== "boolean" || !Array.isArray(rule.scenes))
      continue;
    const options = sceneOptions(item);
    const selected = options.filter((scene) => rule.scenes.includes(scene));
    if (options.length && !selected.length) continue;
    rules[item.value] = { enabled: rule.enabled, scenes: selected };
  }
  return rules;
}

export async function playExpression(
  avatar: BoopFace,
  action: ExpressionAction,
  settings: ExpressionSettings,
) {
  const item = expressions.find((item) => item.value === action)!;
  const value = settings[action] ?? item.initial;
  if (item.kind === "hold") avatar.expressionHolds = { [action]: value * 1000 };
  const rounds =
    item.kind === "repeat" &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches
      ? value
      : 1;
  for (let i = 0; i < rounds; i++) {
    const playback = avatar.play(action);
    // BoopFace resolves play() on cancellation too. Only repeat completed rounds.
    let finished = false;
    function onState({ detail }: CustomEvent<BoopFaceActionStateDetail>) {
      finished = detail.action === action && detail.phase === "end";
    }
    avatar.addEventListener("action-state", onState);
    await playback;
    avatar.removeEventListener("action-state", onState);
    if (!finished || !avatar.isConnected) break;
  }
}

// Only the five native waiting variants have a continuous playback API.
const waitingVariants: Partial<
  Record<ExpressionAction, BoopFaceWaitingOptions["variant"]>
> = {
  "waiting-spin": "spin",
  "waiting-wave": "wave",
  "waiting-wrap": "wrap",
  "waiting-cross": "cross",
  "waiting-bloom": "bloom",
};

export function startActivity(
  avatar: BoopFace,
  action: ExpressionAction,
  settings: ExpressionSettings,
  previewDone?: () => void,
) {
  const item = expressions.find((item) => item.value === action)!;
  const value = settings[action] ?? item.initial;
  let active = true;
  let timer: number | undefined;
  function stop() {
    if (!active) return;
    active = false;
    window.clearTimeout(timer);
    if (action === "idle") avatar.setIdleGaze(false);
    avatar.reset();
  }
  function finish() {
    if (!active) return;
    stop();
    previewDone?.();
  }
  if (item.kind === "repeat" || item.kind === "hold") {
    void playExpression(avatar, action, settings).then(finish);
  } else if (action === "idle" || action === "sleep" || action === "wake") {
    if (action === "idle") avatar.setIdleGaze(true);
    else void avatar.sleep();
    if (action === "wake") {
      timer = window.setTimeout(() => {
        void Promise.resolve(avatar.wake()).then(finish);
      }, item.baseMs - 750);
    } else timer = window.setTimeout(finish, item.baseMs);
  } else {
    if (action === "input") void avatar.input(true);
    else if (action === "listening") void avatar.startListening();
    else if (action === "speaking") void avatar.startSpeaking();
    else if (action === "shape-wait") {
      async function loop() {
        while (active && avatar.isConnected) await avatar.play("shape-wait");
      }
      void loop();
    } else if (waitingVariants[action])
      void avatar.startWaiting({ variant: waitingVariants[action] });
    if (value || previewDone)
      timer = window.setTimeout(finish, value ? value * 1000 : item.baseMs);
  }
  return stop;
}
