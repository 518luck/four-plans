import type {
  BoopFace,
  BoopFaceAction,
  BoopFaceActionStateDetail,
} from "boopface";

// baseMs is the entry + exit for a held pose, or one full round of a gesture.
export const expressions = [
  {
    value: "success",
    label: "开心庆祝",
    detail: "笑眼",
    unit: "秒",
    min: 0.5,
    initial: 4,
    baseMs: 1240,
  },
  {
    value: "love",
    label: "爱心",
    detail: "心形",
    unit: "秒",
    min: 0.5,
    initial: 5,
    baseMs: 910,
  },
  {
    value: "smug-bounce",
    label: "得意弹跳",
    detail: "得意笑眼",
    unit: "秒",
    min: 1.5,
    initial: 4,
    baseMs: 620,
  },
  {
    value: "bow",
    label: "鞠躬",
    detail: "低头",
    unit: "秒",
    min: 0.5,
    initial: 1.5,
    baseMs: 1806,
  },
  {
    value: "failure",
    label: "沮丧",
    detail: "低头",
    unit: "秒",
    min: 0.5,
    initial: 3,
    baseMs: 2000,
  },
  {
    value: "wary",
    label: "警惕",
    detail: "警惕眼神",
    unit: "秒",
    min: 2,
    initial: 4,
    baseMs: 1147,
  },
  {
    value: "affirm",
    label: "点头肯定",
    detail: "点头",
    unit: "次",
    min: 1,
    initial: 2,
    baseMs: 1360,
  },
  {
    value: "wink",
    label: "挤眼",
    detail: "挤眼",
    unit: "次",
    min: 1,
    initial: 2,
    baseMs: 2200,
  },
  {
    value: "bounce",
    label: "弹跳",
    detail: "连续弹跳",
    unit: "次",
    min: 1,
    initial: 1,
    baseMs: 4400,
  },
] as const satisfies readonly {
  value: BoopFaceAction;
  label: string;
  detail: string;
  unit: "秒" | "次";
  min: number;
  initial: number;
  baseMs: number;
}[];

export type Expression = (typeof expressions)[number];
export type ExpressionSettings = Partial<Record<Expression["value"], number>>;

export function expressionRange({ unit, min }: Expression) {
  return unit === "秒" ? { min, max: 10, step: 0.5 } : { min, max: 3, step: 1 };
}

export function readExpressions(saved: string | null): ExpressionSettings {
  const settings: ExpressionSettings = {};
  if (!saved) return settings;
  try {
    const values = JSON.parse(saved);
    for (const item of expressions) {
      const value = values?.[item.value];
      const { min, max, step } = expressionRange(item);
      if (
        typeof value === "number" &&
        value >= min &&
        value <= max &&
        value % step === 0
      )
        settings[item.value] = value;
    }
  } catch {
    return {};
  }
  return settings;
}

export async function playExpression(
  avatar: BoopFace,
  action: BoopFaceAction,
  settings: ExpressionSettings,
) {
  const item = expressions.find((item) => item.value === action);
  const value = item ? (settings[item.value] ?? item.initial) : 1;
  if (item?.unit === "秒") {
    avatar.expressionHolds = { [item.value]: value * 1000 };
  }
  const rounds =
    item?.unit === "次" &&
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
