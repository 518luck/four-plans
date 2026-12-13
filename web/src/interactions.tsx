import { Button } from "@/components/ui/button";
import {
  playExpression,
  startActivity,
  type ExpressionSettings,
  type ExpressionRules,
  type FeedbackScene,
} from "./mascotExpressions";
import { createBoopFaceScheduler } from "./boopFaceScheduler";
import { Badge } from "@/components/ui/badge";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import {
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type DetailedHTMLProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
  type Ref,
  type WheelEvent,
} from "react";
import {
  animate,
  motion,
  useMotionValue,
  useReducedMotion,
} from "motion/react";
import "boopface";
import type {
  BoopFace,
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

export type BoopFaceActivity = {
  waiting?: boolean;
  typing?: boolean;
  listening?: boolean;
};

type BoopFaceState = BoopFaceActivity & {
  feedback?: { id: number; action: FeedbackScene };
};

export type BoopFaceUpdate = BoopFaceActivity & { action?: FeedbackScene };

export function BoopFaceMascot({
  ref,
  name,
  skin,
  waiting = false,
  expressions,
  rules,
  listening = false,
  speaking = false,
  feedback,
  typing = false,
  onOpenAssistant,
}: BoopFaceState & {
  expressions: ExpressionSettings;
  rules: ExpressionRules;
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
  const reduced = useReducedMotion();
  const gaze = !reduced && rules.idle?.enabled !== false;
  const sleep = !reduced && rules.sleep?.enabled !== false;
  const activity = listening
    ? "listening"
    : speaking
      ? "speaking"
      : waiting
        ? "waiting"
        : typing
          ? "input"
          : null;
  const canGreet = activity === null;

  useImperativeHandle(
    ref,
    () => () => {
      const avatar = avatarRef.current;
      if (!avatar || !canGreet || playingFeedback.current || reduced) return;
      schedule(
        "task_done",
        (action) => void playExpression(avatar, action, expressions),
        rules,
      );
    },
    [canGreet, schedule, expressions, rules, reduced],
  );

  useLayoutEffect(() => {
    const avatar = avatarRef.current;
    if (!avatar) return;
    // React assigns JSX props to matching DOM properties, and BoopFace's view is read-only.
    avatar.setAttribute("view", "3d");
    avatar.setPointerFollow(false);
    avatar.setIdleGaze(gaze);
  }, [gaze]);

  useEffect(() => {
    if (!sleep) avatarRef.current?.reset();
  }, [sleep]);

  useEffect(() => {
    const avatar = avatarRef.current;
    if (!avatar) return;
    let active = true;
    let stopActivity: (() => void) | undefined;

    function resumeActivity() {
      if (
        !active ||
        !avatar ||
        !activity ||
        (activity === "speaking" && reduced)
      )
        return;
      schedule(
        activity,
        (action) => {
          stopActivity = startActivity(avatar, action, expressions);
        },
        rules,
      );
    }

    const newFeedback = feedback && playedFeedback.current !== feedback.id;
    if (newFeedback) {
      playedFeedback.current = feedback.id;
      schedule(
        feedback.action,
        (action) => {
          const playback = playExpression(avatar, action, expressions).then(
            () => {
              if (playingFeedback.current === playback) {
                playingFeedback.current = undefined;
              }
            },
          );
          playingFeedback.current = playback;
        },
        rules,
      );
    }
    if (
      activity !== "speaking" &&
      activity !== "listening" &&
      // A fast reply can arrive one render before the waiting flag clears.
      (activity !== "waiting" || newFeedback) &&
      playingFeedback.current
    ) {
      void playingFeedback.current.then(resumeActivity);
    } else {
      resumeActivity();
    }

    return () => {
      active = false;
      stopActivity?.();
    };
  }, [activity, feedback, schedule, expressions, rules, reduced]);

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
        if (!avatar || !canGreet || playingFeedback.current) return;
        schedule(
          "greet",
          (action) => void playExpression(avatar, action, expressions),
          rules,
        );
      }}
    >
      <boop-face
        ref={avatarRef}
        color="#08090b"
        skin={skin ?? undefined}
        motion="auto"
        auto-sleep={sleep ? String((expressions.sleep ?? 120) * 1000) : "0"}
        wake-on={rules.wake?.enabled === false ? "manual" : "activity"}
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

export function RulerSlider({
  value,
  min,
  max,
  step = 1,
  majorStep = 5,
  tickGap = 10,
  unit = "",
  prefix = "",
  ariaLabel,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  majorStep?: number;
  tickGap?: number;
  unit?: string;
  prefix?: string;
  ariaLabel: string;
  onChange: (next: number) => void;
}) {
  const reduced = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");

  const clampAndSnap = (raw: number) => {
    const clamped = Math.min(max, Math.max(min, raw));
    const snapped = Math.round((clamped - min) / step) * step + min;
    return Number(Math.min(max, Math.max(min, snapped)).toFixed(2));
  };

  const displayValue = clampAndSnap(value);
  const totalSteps = Math.round((max - min) / step);
  const currentIndex = Math.round((displayValue - min) / step);
  const minX = -(totalSteps * tickGap);
  const maxX = 0;

  const stripX = useMotionValue(-(currentIndex * tickGap));
  const animStopRef = useRef<{ stop: () => void } | null>(null);
  const draggingRef = useRef(false);
  const wheelSnapTimerRef = useRef<number | undefined>(undefined);
  const lastCommittedValueRef = useRef(displayValue);
  lastCommittedValueRef.current = displayValue;

  const dragMetaRef = useRef<{
    startPointerX: number;
    startStripX: number;
    lastPointerX: number;
    lastTime: number;
    velocityX: number;
    moved: boolean;
  } | null>(null);

  const springToIndex = (idx: number, velocity = 0) => {
    animStopRef.current?.stop();
    const clampedIdx = Math.min(totalSteps, Math.max(0, idx));
    const targetX = -(clampedIdx * tickGap);
    if (reduced) {
      stripX.set(targetX);
      return;
    }
    animStopRef.current = animate(stripX, targetX, {
      type: "spring",
      stiffness: 420,
      damping: 32,
      mass: 0.7,
      velocity,
    });
  };

  // 键盘和直接输入修改数值后，将对应刻度移到指示线下。
  useEffect(() => {
    if (draggingRef.current) return;
    springToIndex(currentIndex);
  }, [currentIndex, tickGap]);

  useEffect(() => {
    return () => {
      animStopRef.current?.stop();
      window.clearTimeout(wheelSnapTimerRef.current);
    };
  }, []);

  const commitValueFromX = (rawX: number) => {
    const clampedX = Math.min(maxX, Math.max(minX, rawX));
    const idx = Math.round(-clampedX / tickGap);
    const next = clampAndSnap(min + idx * step);
    if (next !== lastCommittedValueRef.current) {
      lastCommittedValueRef.current = next;
      onChange(next);
    }
  };

  const applyRubberBand = (rawX: number) => {
    if (rawX > maxX) return maxX + (rawX - maxX) * 0.25;
    if (rawX < minX) return minX + (rawX - minX) * 0.25;
    return rawX;
  };

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    animStopRef.current?.stop();
    window.clearTimeout(wheelSnapTimerRef.current);
    draggingRef.current = true;
    setDragging(true);
    const now = performance.now();
    dragMetaRef.current = {
      startPointerX: event.clientX,
      startStripX: stripX.get(),
      lastPointerX: event.clientX,
      lastTime: now,
      velocityX: 0,
      moved: false,
    };
  };

  const handlePointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const meta = dragMetaRef.current;
    if (!meta) return;
    const dx = event.clientX - meta.startPointerX;
    if (Math.abs(dx) > 3) meta.moved = true;

    const now = performance.now();
    const dt = Math.max(4, now - meta.lastTime);
    const instVelocity = ((event.clientX - meta.lastPointerX) / dt) * 1000;
    // 平滑低通滤波速度，防止松手瞬间噪声甩飞
    meta.velocityX = meta.velocityX * 0.55 + instVelocity * 0.45;
    meta.lastPointerX = event.clientX;
    meta.lastTime = now;

    const nextRawX = meta.startStripX + dx;
    stripX.set(applyRubberBand(nextRawX));
    commitValueFromX(nextRawX);
  };

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const meta = dragMetaRef.current;
    dragMetaRef.current = null;
    draggingRef.current = false;
    setDragging(false);
    if (!meta) return;

    // 单击刻度位置：丝滑弹簧跳转到该刻度
    const canceled = event.type === "pointercancel";
    if (!canceled && !meta.moved && trackRef.current) {
      const rect = trackRef.current.getBoundingClientRect();
      const centerX = rect.left + rect.width / 2;
      const dx = event.clientX - centerX;
      const stepDelta = Math.round(dx / tickGap);
      if (stepDelta !== 0) {
        const targetIdx = Math.min(
          totalSteps,
          Math.max(0, currentIndex + stepDelta),
        );
        const nextVal = clampAndSnap(min + targetIdx * step);
        if (nextVal !== lastCommittedValueRef.current) {
          onChange(nextVal);
        }
        springToIndex(targetIdx);
        return;
      }
    }

    // 惯性外推落点并磁吸至最近整数刻度
    const currentX = stripX.get();
    const staleMs = performance.now() - meta.lastTime;
    const v = canceled || staleMs > 70 ? 0 : meta.velocityX;
    const projectedX = currentX + v * 0.12;
    const clampedProjected = Math.min(maxX, Math.max(minX, projectedX));
    const targetIdx = Math.round(-clampedProjected / tickGap);
    const nextVal = clampAndSnap(min + targetIdx * step);
    if (nextVal !== lastCommittedValueRef.current) {
      onChange(nextVal);
    }
    springToIndex(targetIdx, v);
  };

  const handleWheel = (event: WheelEvent<HTMLDivElement>) => {
    const delta =
      Math.abs(event.deltaX) > Math.abs(event.deltaY)
        ? event.deltaX
        : event.deltaY;
    if (Math.abs(delta) < 1) return;
    animStopRef.current?.stop();
    const nextRawX = Math.min(
      maxX,
      Math.max(minX, stripX.get() - delta * 0.65),
    );
    stripX.set(nextRawX);
    commitValueFromX(nextRawX);

    window.clearTimeout(wheelSnapTimerRef.current);
    wheelSnapTimerRef.current = window.setTimeout(() => {
      const idx = Math.round(-stripX.get() / tickGap);
      springToIndex(idx);
    }, 95);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
      event.preventDefault();
      onChange(clampAndSnap(displayValue - step));
    } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
      event.preventDefault();
      onChange(clampAndSnap(displayValue + step));
    } else if (event.key === "PageDown") {
      event.preventDefault();
      onChange(clampAndSnap(displayValue - majorStep));
    } else if (event.key === "PageUp") {
      event.preventDefault();
      onChange(clampAndSnap(displayValue + majorStep));
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      onChange(event.key === "Home" ? min : max);
    }
  };

  const commitDraft = () => {
    setEditing(false);
    const num = Number(draft);
    if (draft.trim() && Number.isFinite(num) && num >= 0 && num <= 10000) {
      onChange(Math.round(num * 10) / 10);
    }
  };

  const ticks = [];
  const halfMajor = majorStep / 2;
  for (let i = 0; i <= totalSteps; i++) {
    const val = Number((min + i * step).toFixed(2));
    const isMajor =
      Math.abs(val % majorStep) < 1e-6 || val === min || val === max;
    const isMid =
      !isMajor && halfMajor >= step && Math.abs(val % halfMajor) < 1e-6;
    const dist = Math.abs(i - currentIndex);
    ticks.push({ i, val, isMajor, isMid, near: dist <= 3, active: dist === 0 });
  }

  return (
    <div className={`bencho-ruler${dragging ? " is-dragging" : ""}`}>
      <div className="bencho-ruler-readout">
        {editing ? (
          <input
            type="number"
            className="bencho-ruler-input"
            aria-label={ariaLabel}
            autoFocus
            value={draft}
            min={0}
            max={10000}
            step={step}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commitDraft}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                commitDraft();
              } else if (e.key === "Escape") {
                setEditing(false);
              }
            }}
          />
        ) : (
          <button
            type="button"
            className="bencho-ruler-value"
            title="点击直接输入数值，或左右拖动下方刻度尺"
            onClick={() => {
              setDraft(String(value));
              setEditing(true);
            }}
          >
            {prefix && <small className="bencho-ruler-prefix">{prefix}</small>}
            <RollingNumber value={value} motionBlur />
            {unit && <small className="bencho-ruler-unit">{unit}</small>}
          </button>
        )}
      </div>

      <div
        ref={trackRef}
        className="bencho-ruler-viewport"
        role="slider"
        tabIndex={0}
        aria-label={ariaLabel}
        aria-valuemin={min}
        aria-valuemax={max}
        aria-valuenow={displayValue}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
      >
        <motion.div
          className="bencho-ruler-strip"
          style={{ x: stripX }}
          aria-hidden="true"
        >
          {ticks.map((tick) => (
            <div
              key={tick.i}
              className={`bencho-ruler-tick${tick.isMajor ? " is-major" : tick.isMid ? " is-mid" : ""}${tick.near ? " is-near" : ""}${tick.active ? " is-active" : ""}`}
              style={{ left: `${tick.i * tickGap}px` }}
            >
              <i />
              {tick.isMajor && <span>{tick.val}</span>}
            </div>
          ))}
        </motion.div>
        <span className="bencho-ruler-needle" aria-hidden="true" />
      </div>
    </div>
  );
}
