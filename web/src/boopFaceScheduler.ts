import type { BoopFaceAction } from "boopface";

const BOOP_FACE_CUES = {
  task_done: {
    probability: 0.35,
    actions: ["success", "smug-bounce", "bounce", "wink"],
  },
  greet: {
    probability: 1,
    actions: ["wink", "love", "bounce", "smug-bounce", "bow"],
  },
} as const satisfies Record<
  string,
  { probability: number; actions: readonly BoopFaceAction[] }
>;

type BoopFacePlayback =
  | { kind: keyof typeof BOOP_FACE_CUES }
  | { kind: "feedback"; action: BoopFaceAction };

const BOOP_FACE_COOLDOWN_MS = 28_000;

export function createBoopFaceScheduler(
  now = () => performance.now(),
  random = Math.random,
) {
  let lastPlayedAt = -Infinity;
  let recentActions: BoopFaceAction[] = [];

  return (
    cue: BoopFacePlayback,
    play: (action: BoopFaceAction) => void,
    allowed = true,
  ) => {
    const time = now();
    let action: BoopFaceAction;
    if (cue.kind === "feedback") {
      action = cue.action;
    } else {
      if (!allowed) return;
      const { probability, actions } = BOOP_FACE_CUES[cue.kind];
      if (
        cue.kind !== "greet" &&
        (time - lastPlayedAt < BOOP_FACE_COOLDOWN_MS || random() >= probability)
      ) {
        return;
      }

      const pool: readonly BoopFaceAction[] = actions;
      const fresh = pool.filter(
        (candidate) => !recentActions.includes(candidate),
      );
      const choices = fresh.length
        ? fresh
        : pool.filter((candidate) => candidate !== recentActions[0]);
      action = choices[Math.floor(random() * choices.length)];
    }

    play(action);
    lastPlayedAt = time;
    recentActions = [action, ...recentActions].slice(0, 3);
  };
}
