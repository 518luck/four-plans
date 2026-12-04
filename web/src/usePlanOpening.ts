import {
  useCallback,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
} from "react";
import type { Board } from "../../shared/contracts";
import {
  conversationPaces,
  personalityProfile,
  defaultPersonality,
  type MascotPersonalityId,
} from "../../shared/mascotPersonalities.mts";
import {
  chooseOpening,
  rememberOpening,
  sampleIdleTiming,
  type SeenTopics,
} from "../../shared/planConversation.mts";
import { today } from "./api";

export type PlanTopic = NonNullable<ReturnType<typeof chooseOpening>>;
const offerLifetime = 30_000;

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
        lastOpeningAt: previous?.lastOpeningAt,
        pauseFraction: previous?.pauseFraction,
      };
}

export function usePlanOpening(
  board: Board | null,
  enabled: boolean,
  username: string,
  personality: MascotPersonalityId = defaultPersonality,
  composing: boolean,
) {
  const pace = conversationPaces[personalityProfile(personality).pace];
  const [offer, setOffer] = useState<PlanTopic | null>(null);
  const seen = useRef<SeenTopics | null>(null);
  const dismiss = useCallback(() => setOffer(null), []);
  const hasOpenOffer = useEffectEvent(() => offer !== null);
  const check = useEffectEvent(
    (
      since: number,
      now: number,
      idle: ReturnType<typeof sampleIdleTiming> | null,
    ) => {
      if (
        !board ||
        offer ||
        composing ||
        board.date !== today() ||
        !document.hasFocus() ||
        document.activeElement?.matches(
          "input, textarea, select, [contenteditable=true]",
        ) ||
        document.querySelector(":popover-open, dialog[open]")
      )
        return;
      const key = "four-plans-conversation-" + username;
      const previous = readSeen(key, board.date, seen.current);
      const topic = chooseOpening(
        board,
        previous,
        since,
        now,
        idle,
        personality,
      );
      if (!topic) return;
      seen.current = rememberOpening(previous, topic.opening, now);
      try {
        localStorage.setItem(key, JSON.stringify(seen.current));
      } catch {
        /* Keep the record in memory for this visit. */
      }
      setOffer(topic);
      return true;
    },
  );

  useEffect(() => {
    if (!enabled) {
      dismiss();
      return;
    }
    let lastCheck = Date.now();
    let lastActivity = lastCheck;
    let idleTiming: ReturnType<typeof sampleIdleTiming> | null = null;
    let offeredDuringIdle = false;
    function activity() {
      lastActivity = Date.now();
      idleTiming = null;
      if (!hasOpenOffer()) offeredDuringIdle = false;
    }
    function reset() {
      activity();
      lastCheck = lastActivity;
      dismiss();
    }
    const events = [
      "pointerdown",
      "pointermove",
      "keydown",
      "scroll",
      "focusin",
    ];
    events.forEach((name) => window.addEventListener(name, activity, true));
    window.addEventListener("blur", reset);
    window.addEventListener("focus", reset);
    document.addEventListener("visibilitychange", reset);
    const timer = window.setInterval(() => {
      const now = Date.now();
      // A suspended tab can miss an entire reminder window.
      if (!document.hidden && now - lastCheck <= 5_000) {
        // Keep the same decision throughout this pause, including a decision to stay quiet.
        idleTiming ??= sampleIdleTiming(pace);
        if (
          check(
            lastCheck,
            now,
            !offeredDuringIdle && now - lastActivity >= idleTiming.waitMs
              ? idleTiming
              : null,
          )
        )
          offeredDuringIdle = true;
      } else {
        lastActivity = now;
        idleTiming = null;
      }
      lastCheck = now;
    }, 1000);
    return () => {
      clearInterval(timer);
      events.forEach((name) =>
        window.removeEventListener(name, activity, true),
      );
      window.removeEventListener("blur", reset);
      window.removeEventListener("focus", reset);
      document.removeEventListener("visibilitychange", reset);
    };
  }, [enabled, dismiss, username, pace]);

  useEffect(() => {
    if (!offer || composing) return;
    const timer = window.setTimeout(dismiss, offerLifetime);
    return () => clearTimeout(timer);
  }, [offer, composing, dismiss]);
  return { offer: enabled ? offer : null, dismiss };
}
