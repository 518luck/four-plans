import { Button } from "@/components/ui/button";
import { createBoopFaceScheduler } from "./boopFaceScheduler";
import { Badge } from "@/components/ui/badge";
import { Slider } from "@/components/ui/slider";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import { Input } from "@/components/ui/input";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type DetailedHTMLProps,
  type ReactNode,
  type Ref,
} from "react";
import { motion, useReducedMotion } from "motion/react";
import "boopface";
import type {
  BoopFace,
  BoopFaceAction,
  BoopFaceMotion,
  BoopFaceSkin,
  BoopFaceWakeOn,
} from "boopface";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "boop-face": DetailedHTMLProps<HTMLAttributes<BoopFace>, BoopFace> & {
        size?: string;
        skin?: string;
        "auto-sleep"?: string;
        "wake-on"?: BoopFaceWakeOn;
        motion?: BoopFaceMotion;
      };
    }
  }
}

const DIGIT_SPRING = {
  type: "spring",
  stiffness: 340,
  damping: 28,
  mass: 0.8,
} as const;

export function isInOpenSelect(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    CSS.supports("selector(select:open)") &&
    target.closest("select:open") !== null
  );
}

export type BoopFaceActivity = {
  waiting?: boolean;
  typing?: boolean;
};

type BoopFaceState = BoopFaceActivity & {
  feedback?: { id: number; action: BoopFaceAction };
};

export type BoopFaceUpdate = BoopFaceActivity & { action?: BoopFaceAction };

export function BoopFaceMascot({
  ref,
  name,
  skin,
  waiting = false,
  speaking = false,
  feedback,
  typing = false,
  onOpenAssistant,
}: BoopFaceState & {
  speaking?: boolean;
  name: string;
  skin: BoopFaceSkin | null;
  ref?: Ref<() => void>;
  onOpenAssistant?: () => void;
}) {
  const avatarRef = useRef<BoopFace>(null);
  const playedFeedback = useRef<number>(undefined);
  const playingFeedback = useRef<Promise<void> | undefined>(undefined);
  const [schedule] = useState(createBoopFaceScheduler);
  const activity = speaking
    ? "speaking"
    : waiting
      ? "waiting"
      : typing
        ? "typing"
        : null;
  const canGreet = activity === null;

  useImperativeHandle(
    ref,
    () => () => {
      const avatar = avatarRef.current;
      if (!avatar) return;
      schedule(
        { kind: "task_done" },
        (action) => void avatar.play(action),
        canGreet &&
          !playingFeedback.current &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      );
    },
    [canGreet, schedule],
  );

  useLayoutEffect(() => {
    const avatar = avatarRef.current;
    if (!avatar) return;
    // React assigns JSX props to matching DOM properties, and BoopFace's view is read-only.
    avatar.setAttribute("view", "3d");
    avatar.setPointerFollow(false);
    avatar.setIdleGaze(false);
  }, []);

  useEffect(() => {
    const avatar = avatarRef.current;
    if (!avatar) return;
    let active = true;
    let stopActivity: (() => void) | undefined;

    function resumeActivity() {
      if (!active || !avatar) return;
      if (activity === "speaking") {
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches)
          return;
        void avatar.startSpeaking();
        stopActivity = () => {
          avatar.reset();
        };
      } else if (activity === "waiting") {
        schedule({ kind: "feedback", action: "waiting-bloom" }, () => {
          void avatar.startWaiting({ variant: "bloom" });
        });
        stopActivity = () => avatar.stopWaiting();
      } else if (activity === "typing") {
        schedule({ kind: "feedback", action: "input" }, () => {
          void avatar.input(true);
        });
        stopActivity = () => void avatar.input(false);
      }
    }

    if (feedback && playedFeedback.current !== feedback.id) {
      playedFeedback.current = feedback.id;
      schedule({ kind: "feedback", action: feedback.action }, (action) => {
        const playback = Promise.resolve(avatar.play(action)).then(() => {
          if (playingFeedback.current === playback) {
            playingFeedback.current = undefined;
          }
        });
        playingFeedback.current = playback;
      });
    }
    if (activity !== "speaking" && playingFeedback.current) {
      void playingFeedback.current.then(resumeActivity);
    } else {
      resumeActivity();
    }

    return () => {
      active = false;
      stopActivity?.();
    };
  }, [activity, feedback, schedule]);

  return (
    <Button
      variant="ghost"
      className="size-auto p-0"
      title={onOpenAssistant ? `打开${name}助手` : `和${name}打招呼`}
      aria-label={onOpenAssistant ? `打开${name}助手` : `和${name}打招呼`}
      aria-disabled={!onOpenAssistant && !canGreet}
      onClick={() => {
        if (onOpenAssistant) {
          onOpenAssistant();
          return;
        }
        const avatar = avatarRef.current;
        if (!avatar) return;
        schedule(
          { kind: "greet" },
          (action) => void avatar.play(action),
          canGreet && !playingFeedback.current,
        );
      }}
    >
      <boop-face
        ref={avatarRef}
        color="#08090b"
        skin={skin ?? undefined}
        motion="auto"
        aria-hidden="true"
      />
    </Button>
  );
}

type FilterOption<T extends string> = {
  value: T;
  label: string;
  count?: number;
};

export function FilterToggleGroup<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className,
  activeIndicator,
}: {
  items: FilterOption<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
  activeIndicator?: ReactNode;
}) {
  return (
    <ToggleGroup
      aria-label={ariaLabel}
      className={cn("max-w-full flex-wrap", className)}
      value={[value]}
      onValueChange={([next]) => {
        const selected = items.find((item) => item.value === next);
        if (selected) onChange(selected.value);
      }}
    >
      {items.map((item) => (
        <ToggleGroupItem
          className="relative"
          size="sm"
          key={item.value}
          value={item.value}
        >
          {item.label}
          {item.count !== undefined && (
            <Badge variant="secondary">{item.count}</Badge>
          )}
          {item.value === value && activeIndicator}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  );
}

const DIGITS = ["0", "1", "2", "3", "4", "5", "6", "7", "8", "9"];

/** 单列数字滚筒：当某一位数值发生跳变时短暂触发垂直动态模糊 */
function RollingDigitCol({
  digit,
  delay,
  motionBlur,
}: {
  digit: number;
  delay: number;
  motionBlur: boolean;
}) {
  const [blurring, setBlurring] = useState(false);
  const prevDigitRef = useRef(digit);

  useEffect(() => {
    if (!motionBlur) return;
    if (prevDigitRef.current !== digit) {
      prevDigitRef.current = digit;
      setBlurring(true);
      const timer = window.setTimeout(() => setBlurring(false), 110);
      return () => window.clearTimeout(timer);
    }
  }, [digit, motionBlur]);

  return (
    <span className="rolling-col" aria-hidden="true">
      <motion.span
        className={`rolling-track${blurring ? " is-blurring" : ""}`}
        initial={false}
        animate={{ y: `-${digit * 10}%` }}
        transition={{ ...DIGIT_SPRING, delay }}
      >
        {DIGITS.map((d) => (
          <span key={d} className="rolling-digit">
            {d}
          </span>
        ))}
      </motion.span>
    </span>
  );
}

/** Bencho Rolling counter 风格滚动数字：逐位垂直弹簧滚动，支持动态模糊残影 */
export function RollingNumber({
  value,
  prefix = "",
  suffix = "",
  className = "",
  motionBlur = false,
}: {
  value: string | number;
  prefix?: string;
  suffix?: string;
  className?: string;
  motionBlur?: boolean;
}) {
  const reduced = useReducedMotion();
  const text = String(value);

  if (reduced) {
    return (
      <span className={`rolling-number ${className}`}>
        {prefix}
        {text}
        {suffix}
      </span>
    );
  }

  const chars = [...text];
  return (
    <span
      className={`rolling-number ${className}`}
      aria-label={`${prefix}${text}${suffix}`}
    >
      {prefix && (
        <span className="rolling-affix" aria-hidden="true">
          {prefix}
        </span>
      )}
      {chars.map((char, index) => {
        const digit = Number(char);
        if (!/^\d$/.test(char)) {
          return (
            <span
              key={`sep-${index}-${char}`}
              className="rolling-sep"
              aria-hidden="true"
            >
              {char}
            </span>
          );
        }
        const delay = motionBlur ? 0 : (chars.length - 1 - index) * 0.022;
        return (
          <RollingDigitCol
            key={`col-${chars.length - index}`}
            digit={digit}
            delay={delay}
            motionBlur={motionBlur}
          />
        );
      })}
      {suffix && (
        <span className="rolling-affix" aria-hidden="true">
          {suffix}
        </span>
      )}
    </span>
  );
}

export function NumericSlider({
  value,
  min,
  max,
  step = 1,
  majorStep = 5,
  unit,
  prefix,
  ariaLabel,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  majorStep?: number;
  unit: string;
  prefix?: string;
  ariaLabel: string;
  onChange: (next: number) => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  function commit() {
    if (draft === null) return;
    const next = Number(draft);
    if (draft.trim() && Number.isFinite(next) && next >= 0 && next <= 10000) {
      onChange(Math.round(next * 10) / 10);
    }
    setDraft(null);
  }

  return (
    <div className="grid gap-3">
      <div className="flex items-center gap-2">
        {prefix && <span aria-hidden="true">{prefix}</span>}
        <Input
          type="number"
          className="w-24"
          aria-label={ariaLabel}
          min={0}
          max={10000}
          step={step}
          value={draft ?? value}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Escape") setDraft(null);
            if (event.key === "Enter") {
              event.preventDefault();
              commit();
            }
          }}
        />
        <span>{unit}</span>
      </div>
      <Slider
        aria-label={ariaLabel}
        min={min}
        max={max}
        step={step}
        largeStep={majorStep}
        value={Math.max(min, Math.min(max, value))}
        onValueChange={(next) => {
          if (typeof next !== "number") return;
          setDraft(null);
          onChange(next);
        }}
      />
    </div>
  );
}
