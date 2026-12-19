import { beijingDate } from "../../shared/planDates.mts";
import {
  useCallback,
  useEffect,
  useEffectEvent,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  Board,
  GeneratedSmallTalk,
  SmallTalkScene,
} from "../../shared/contracts";
import {
  recentSmallTalk,
  defaultPersonality,
  personalityTuning,
  type MascotPersonalityId,
  type PersonalityOverrides,
} from "../../shared/mascotPersonalities.mts";
import {
  chooseOpening,
  rememberOpening,
  scanReminderWindow,
  socialOpeningReady,
  smallTalkTopic,
  type SeenTopics,
} from "../../shared/planConversation.mts";
import { generateMascotSmallTalk } from "./api";

export type PlanTopic = NonNullable<ReturnType<typeof chooseOpening>>;
const offerLifetime = 30_000;
const interactionWindow = 2_500;

function welcomeKey(username: string) {
  return "four-plans-mascot-welcomed-" + username;
}

export function resetPlanWelcome(username: string) {
  try {
    sessionStorage.removeItem(welcomeKey(username));
  } catch {}
}

function readSeen(
  key: string,
  date: string,
  fallback: SeenTopics | null,
): SeenTopics {
  let previous = fallback;
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    if (
      typeof saved?.date === "string" &&
      typeof saved.focus === "boolean" &&
      Array.isArray(saved.taskIds)
    )
      previous = saved;
  } catch {
    // Use this visit's record when browser storage is unavailable.
  }
  return previous?.date === date
    ? previous
    : {
        date,
        focus: false,
        taskIds: [],
        recentSmallTalk: previous?.recentSmallTalk,
        lastOpeningAt: previous?.lastOpeningAt,
        pauseFraction: previous?.pauseFraction,
      };
}

export function usePlanOpening({
  board,
  enabled,
  username,
  personality,
  personalityOverrides,
  mascotPersona,
  smallTalkEnabled,
  blocked,
  composing,
}: {
  board: Board | null;
  enabled: boolean;
  username: string;
  personality?: MascotPersonalityId;
  personalityOverrides?: PersonalityOverrides;
  mascotPersona?: string;
  smallTalkEnabled: boolean;
  blocked: boolean;
  composing: boolean;
}) {
  const tuning = useMemo(
    () =>
      personalityTuning(
        personality ?? defaultPersonality,
        personalityOverrides,
      ),
    [personality, personalityOverrides],
  );
  const socialEnabled = personality !== undefined && tuning.proactive;
  const [offer, setOffer] = useState<PlanTopic | null>(null);
  const seen = useRef<SeenTopics | null>(null);
  const welcomeAttempted = useRef(false);
  const generating = useRef<{
    scene: SmallTalkScene;
    controller: AbortController;
  } | null>(null);
  const generated = useRef<{
    date: string;
    opening: GeneratedSmallTalk;
  } | null>(null);
  const lastAttemptAt = useRef(0);
  const reminderCheckedThrough = useRef<number | null>(null);
  const dismiss = useCallback(() => setOffer(null), []);
  const clearGeneration = useCallback(() => {
    generating.current?.controller.abort();
    generating.current = null;
    generated.current = null;
  }, []);
  const check = useEffectEvent(
    (since: number, now: number, enteredAt: number, interactionAt: number) => {
      if (
        blocked ||
        composing ||
        !document.hasFocus() ||
        document.activeElement?.matches(
          "input, textarea, select, [contenteditable=true]",
        ) ||
        document.querySelector(":popover-open, dialog[open]")
      ) {
        clearGeneration();
        return since;
      }
      const date = beijingDate();
      const currentBoard = board?.date === date ? board : null;
      const key = "four-plans-conversation-" + username;
      const previous = readSeen(key, date, seen.current);
      const reminder = scanReminderWindow(
        currentBoard,
        previous,
        since,
        now,
        offer?.opening.kind !== "reminder",
        personality,
        tuning,
      );
      let topic = reminder.topic;
      // A due reminder can take over a greeting the user hasn't replied to.
      if (offer && !topic) return reminder.checkedThrough;
      if (!topic && socialEnabled) {
        if (generating.current?.scene === "welcome")
          return reminder.checkedThrough;
        if (smallTalkEnabled && !welcomeAttempted.current) {
          try {
            welcomeAttempted.current =
              sessionStorage.getItem(welcomeKey(username)) === "yes";
          } catch {}
        }
        const ready = generated.current;
        let scene: SmallTalkScene | undefined;
        if (smallTalkEnabled && !welcomeAttempted.current) {
          scene = "welcome";
          welcomeAttempted.current = true;
          try {
            sessionStorage.setItem(welcomeKey(username), "yes");
          } catch {}
        } else if (ready?.date === date && ready.opening.scene === "welcome") {
          topic = smallTalkTopic(ready.opening);
        } else if (currentBoard) {
          const timing = {
            ...previous,
            lastOpeningAt: previous.lastOpeningAt ?? enteredAt,
          };
          const afterInteraction = now - interactionAt <= interactionWindow;
          if (socialOpeningReady(tuning, timing, now, afterInteraction)) {
            topic = chooseOpening(
              currentBoard,
              timing,
              now,
              now,
              true,
              personality,
              tuning,
            );
          }
          if (!topic && smallTalkEnabled && ready?.date === date)
            topic = smallTalkTopic(ready.opening);
          if (
            !topic &&
            smallTalkEnabled &&
            !generating.current &&
            socialOpeningReady(
              tuning,
              {
                ...timing,
                lastOpeningAt: Math.max(
                  timing.lastOpeningAt,
                  lastAttemptAt.current,
                ),
              },
              now,
              afterInteraction,
            )
          ) {
            const tasks = currentBoard.buckets.today;
            scene =
              tasks.length &&
              tasks.every((task) => task.done) &&
              !previous.mentionedFinishing
                ? "finished"
                : afterInteraction
                  ? "operation"
                  : "timed";
          }
        }
        if (scene) {
          const controller = new AbortController();
          generating.current = { scene, controller };
          lastAttemptAt.current = now;
          void generateMascotSmallTalk(
            {
              scene,
              recent: recentSmallTalk(
                previous.recentSmallTalk,
                tuning.recentCount,
              ),
            },
            controller.signal,
          )
            .then((opening) => {
              if (opening && !controller.signal.aborted)
                generated.current = { date, opening };
            })
            .catch(() => {
              // A missed casual greeting waits for the next regular interval.
            })
            .finally(() => {
              if (generating.current?.controller === controller)
                generating.current = null;
            });
        }
      }
      if (!topic) return reminder.checkedThrough;
      clearGeneration();
      seen.current = rememberOpening(
        previous,
        topic.opening,
        now,
        Math.random(),
        tuning.recentCount,
      );
      try {
        localStorage.setItem(key, JSON.stringify(seen.current));
      } catch {
        /* Keep the record in memory for this visit. */
      }
      setOffer(topic);
      return reminder.checkedThrough;
    },
  );

  useEffect(() => {
    if (!enabled) {
      reminderCheckedThrough.current = null;
      dismiss();
      return;
    }
    if (!socialEnabled) {
      setOffer((current) =>
        current?.opening.kind === "reminder" ? current : null,
      );
    }
    const enteredAt = Date.now();
    reminderCheckedThrough.current ??= enteredAt;
    let lastTick = enteredAt;
    let interactionAt = -Infinity;
    function activity(event: MouseEvent) {
      if (
        event.isTrusted &&
        event.target instanceof Element &&
        event.target.closest(
          ".plan-card button, .day-overview button, .sidebar button, .mascot-reply-anchor boop-face",
        ) &&
        Math.random() < tuning.smallTalkChance
      ) {
        interactionAt = Date.now();
      }
    }
    function reset() {
      interactionAt = -Infinity;
      lastTick = Date.now();
      reminderCheckedThrough.current = lastTick;
      clearGeneration();
      dismiss();
    }
    if (socialEnabled) window.addEventListener("click", activity, true);
    window.addEventListener("blur", reset);
    window.addEventListener("focus", reset);
    document.addEventListener("visibilitychange", reset);
    const timer = window.setInterval(() => {
      const now = Date.now();
      // A suspended tab can miss an entire reminder window.
      if (!document.hidden && now - lastTick <= 5_000) {
        reminderCheckedThrough.current = check(
          reminderCheckedThrough.current ?? lastTick,
          now,
          enteredAt,
          interactionAt,
        );
      } else {
        reminderCheckedThrough.current = now;
      }
      lastTick = now;
    }, 1000);
    return () => {
      clearInterval(timer);
      clearGeneration();
      window.removeEventListener("click", activity, true);
      window.removeEventListener("blur", reset);
      window.removeEventListener("focus", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [
    enabled,
    socialEnabled,
    dismiss,
    username,
    tuning,
    smallTalkEnabled,
    clearGeneration,
    mascotPersona,
  ]);

  useEffect(() => {
    if (!offer || composing) return;
    const timer = window.setTimeout(dismiss, offerLifetime);
    return () => clearTimeout(timer);
  }, [offer, composing, dismiss]);
  return { offer: enabled ? offer : null, dismiss };
}
