import {
  actionsForScene,
  type ExpressionAction,
  type ExpressionRules,
  type Scene,
} from "./mascotExpressions.ts";

const BOOP_FACE_COOLDOWN_MS = 28_000;

export function createBoopFaceScheduler(
  now = () => performance.now(),
  random = Math.random,
) {
  let lastPlayedAt = -Infinity;
  let recentActions: ExpressionAction[] = [];

  return (
    scene: Scene,
    play: (action: ExpressionAction) => void,
    rules: ExpressionRules = {},
  ) => {
    const time = now();
    const pool = actionsForScene(scene, rules);
    if (!pool.length) return;
    if (
      scene === "task_done" &&
      (time - lastPlayedAt < BOOP_FACE_COOLDOWN_MS || random() >= 0.35)
    )
      return;
    const fresh = pool.filter((action) => !recentActions.includes(action));
    const choices = fresh.length
      ? fresh
      : pool.length > 1
        ? pool.filter((action) => action !== recentActions[0])
        : pool;
    const action = choices[Math.floor(random() * choices.length)];
    play(action);
    lastPlayedAt = time;
    recentActions = [action, ...recentActions].slice(0, 3);
  };
}
