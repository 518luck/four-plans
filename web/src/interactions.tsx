import {
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type DetailedHTMLProps,
  type KeyboardEvent,
  type PointerEvent,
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
  BoopFaceAction,
  BoopFaceMotion,
  BoopFaceWakeOn,
} from "boopface";

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      "boop-face": DetailedHTMLProps<HTMLAttributes<BoopFace>, BoopFace> & {
        size?: string;
        "auto-sleep"?: string;
        "wake-on"?: BoopFaceWakeOn;
        motion?: BoopFaceMotion;
      };
    }
  }
}

const JELLY_SPRING = {
  type: "spring",
  stiffness: 460,
  damping: 26,
  mass: 0.85,
} as const;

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

function boopFaceColor() {
  return document.documentElement.dataset.theme === "dark"
    ? "#23262e"
    : "#08090b";
}

const BOOP_FACE_CUES = {
  welcome: { probability: 0.65, actions: ["bow", "wink", "bounce"] },
  quit_enter: { probability: 0.45, actions: ["affirm", "observe", "love", "wink"] },
  tab_switch: { probability: 0.25, actions: ["inspect", "think", "ponder"] },
  task_done: { probability: 0.35, actions: ["success", "smug-bounce", "bounce", "wink"] },
  restore_view: { probability: 0.5, actions: ["affirm", "bow", "smug", "wink"] },
  greet: { probability: 1, actions: ["wink", "love", "bounce", "smug-bounce", "bow"] },
} as const satisfies Record<
  string,
  { probability: number; actions: readonly BoopFaceAction[] }
>;

export type BoopFaceCueKind = Exclude<keyof typeof BOOP_FACE_CUES, "greet">;

type BoopFacePlayback =
  | { kind: BoopFaceCueKind | "greet" }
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
      const fresh = pool.filter((candidate) => !recentActions.includes(candidate));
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
  size,
  waiting = false,
  feedback,
  typing = false,
}: BoopFaceState & {
  size: number;
  ref?: Ref<(kind: BoopFaceCueKind) => void>;
}) {
  const avatarRef = useRef<BoopFace>(null);
  const playedFeedback = useRef<number>(undefined);
  const playingFeedback = useRef<Promise<void> | undefined>(undefined);
  const [color, setColor] = useState(boopFaceColor);
  const [schedule] = useState(createBoopFaceScheduler);
  const activity = waiting ? "waiting" : typing ? "typing" : null;
  const canGreet = activity === null;

  useImperativeHandle(
    ref,
    () => (kind: BoopFaceCueKind) => {
      const avatar = avatarRef.current;
      if (!avatar) return;
      schedule(
        { kind },
        (action) => void avatar.play(action),
        canGreet &&
          !playingFeedback.current &&
          !window.matchMedia("(prefers-reduced-motion: reduce)").matches,
      );
    },
    [canGreet, schedule],
  );

  useLayoutEffect(() => {
    // React assigns JSX props to matching DOM properties, and BoopFace's view is read-only.
    avatarRef.current?.setAttribute("view", "3d");
  }, []);

  useEffect(() => {
    const updateColor = () => setColor(boopFaceColor());
    const observer = new MutationObserver(updateColor);
    observer.observe(document.documentElement, {
      attributeFilter: ["data-theme"],
    });
    updateColor();
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const avatar = avatarRef.current;
    if (!avatar) return;
    let active = true;
    let stopActivity: (() => void) | undefined;

    function resumeActivity() {
      if (!active || !avatar) return;
      if (activity === "waiting") {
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
    if (playingFeedback.current) {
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
    <boop-face
      ref={avatarRef}
      size={String(size)}
      color={color}
      auto-sleep="30000"
      wake-on="activity"
      motion="auto"
      role="button"
      tabIndex={0}
      title="点一下和 BoopFace 打招呼"
      aria-label="和 BoopFace 打招呼"
      aria-disabled={!canGreet}
      onClick={({ currentTarget: avatar }) => {
        schedule(
          { kind: "greet" },
          (action) => void avatar.play(action),
          canGreet && !playingFeedback.current,
        );
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        if (!event.repeat) event.currentTarget.click();
      }}
    />
  );
}

/** Bencho Check key 风格复选框：中心墨水扩散填充 + 对勾路径绘制 */
export function CheckKey({
  checked,
  disabled,
  ariaLabel,
  onClick,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  onClick: () => void;
}) {
  const reduced = useReducedMotion();
  return (
    <motion.button
      type="button"
      className={`task-check check-key${checked ? " is-checked" : ""}`}
      aria-label={ariaLabel}
      aria-pressed={checked}
      disabled={disabled}
      onClick={onClick}
      whileTap={reduced ? undefined : { scale: 0.88 }}
      animate={
        reduced
          ? undefined
          : checked
            ? { scale: [1, 1.14, 1] }
            : { scale: 1 }
      }
      transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
    >
      <motion.span
        className="check-key-fill"
        aria-hidden="true"
        initial={false}
        animate={{
          scale: checked ? 1 : 0,
          opacity: checked ? 1 : 0,
        }}
        transition={
          reduced
            ? { duration: 0 }
            : { type: "spring", stiffness: 520, damping: 28 }
        }
      />
      <svg
        className="check-key-mark"
        viewBox="0 0 16 16"
        fill="none"
        aria-hidden="true"
      >
        <motion.path
          d="M3.5 8.3L6.6 11.4L12.6 5.2"
          stroke="currentColor"
          strokeWidth="2.1"
          strokeLinecap="round"
          strokeLinejoin="round"
          initial={false}
          animate={{
            pathLength: checked ? 1 : 0,
            opacity: checked ? 1 : 0,
          }}
          transition={
            reduced
              ? { duration: 0 }
              : {
                  pathLength: {
                    duration: 0.2,
                    delay: checked ? 0.05 : 0,
                    ease: "easeOut",
                  },
                  opacity: { duration: 0.1 },
                }
          }
        />
      </svg>
    </motion.button>
  );
}

export type JellyTabItem<T extends string> = {
  value: T;
  label: string;
  count?: number;
};

/** Bencho Jelly tabs 风格分段切换器：共享弹性药丸背景指示器 */
export function JellyTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  className = "",
}: {
  items: JellyTabItem<T>[];
  value: T;
  onChange: (value: T) => void;
  ariaLabel: string;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const pillId = useId();
  return (
    <div className={`jelly-tabs ${className}`} role="tablist" aria-label={ariaLabel}>
      {items.map((item) => {
        const active = item.value === value;
        return (
          <button
            key={item.value}
            type="button"
            role="tab"
            aria-selected={active}
            className={`jelly-tab${active ? " is-active" : ""}`}
            onClick={() => onChange(item.value)}
          >
            {active && (
              <motion.span
                layoutId={pillId}
                className="jelly-tab-pill"
                transition={reduced ? { duration: 0 } : JELLY_SPRING}
              />
            )}
            <span className="jelly-tab-label">
              {item.label}
              {item.count !== undefined && (
                <span className="jelly-tab-count">{item.count}</span>
              )}
            </span>
          </button>
        );
      })}
    </div>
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
    <span className={`rolling-number ${className}`} aria-label={`${prefix}${text}${suffix}`}>
      {prefix && (
        <span className="rolling-affix" aria-hidden="true">
          {prefix}
        </span>
      )}
      {chars.map((char, index) => {
        const digit = Number(char);
        if (!/^\d$/.test(char)) {
          return (
            <span key={`sep-${index}-${char}`} className="rolling-sep" aria-hidden="true">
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

/** Bencho Hold to delete 风格长按确认按钮：蓄力填充后触发危险操作 */
export function HoldToConfirmButton({
  label,
  holdingLabel = "继续按住…",
  onConfirm,
  durationMs = 750,
  disabled = false,
  className = "button danger",
}: {
  label: string;
  holdingLabel?: string;
  onConfirm: () => void | Promise<void>;
  durationMs?: number;
  disabled?: boolean;
  className?: string;
}) {
  const reduced = useReducedMotion();
  const [progress, setProgress] = useState(0);
  const [holding, setHolding] = useState(false);
  const frameRef = useRef<number | null>(null);
  const triggeredRef = useRef(false);
  const onConfirmRef = useRef(onConfirm);
  onConfirmRef.current = onConfirm;

  const stopHold = () => {
    if (frameRef.current !== null) {
      cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    }
    setHolding(false);
    setProgress(0);
  };

  useEffect(() => () => {
    if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
  }, []);

  const startHold = () => {
    if (disabled || frameRef.current !== null) return;
    triggeredRef.current = false;
    setHolding(true);
    const start = performance.now();
    const effectiveDuration = reduced ? 200 : durationMs;

    const tick = (now: number) => {
      const next = Math.min(1, (now - start) / effectiveDuration);
      setProgress(next);
      if (next >= 1) {
        frameRef.current = null;
        setHolding(false);
        setProgress(0);
        if (!triggeredRef.current) {
          triggeredRef.current = true;
          void onConfirmRef.current();
        }
        return;
      }
      frameRef.current = requestAnimationFrame(tick);
    };
    frameRef.current = requestAnimationFrame(tick);
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if ((event.key === "Enter" || event.key === " ") && !event.repeat) {
      event.preventDefault();
      startHold();
    }
  };

  const handleKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      stopHold();
    }
  };

  return (
    <button
      type="button"
      className={`${className} hold-confirm-btn${holding ? " is-holding" : ""}`}
      disabled={disabled}
      aria-label={`${label}（长按确认）`}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        startHold();
      }}
      onPointerUp={stopHold}
      onPointerCancel={stopHold}
      onLostPointerCapture={stopHold}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
      onBlur={stopHold}
    >
      <span
        className="hold-confirm-fill"
        aria-hidden="true"
        style={{ transform: `scaleX(${progress})` }}
      />
      <span className="hold-confirm-label">
        {holding ? holdingLabel : label}
      </span>
    </button>
  );
}

/** Bencho Liquid toggle 风格果冻弹性开关 */
export function LiquidToggle({
  checked,
  onChange,
  ariaLabel,
  disabled = false,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  disabled?: boolean;
}) {
  const reduced = useReducedMotion();
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      className={`liquid-toggle${checked ? " is-checked" : ""}`}
      onClick={() => onChange(!checked)}
    >
      <motion.span
        className="liquid-toggle-thumb"
        aria-hidden="true"
        layout={!reduced}
        animate={
          reduced
            ? undefined
            : {
                scaleX: checked ? [1, 1.24, 1] : [1, 1.24, 1],
              }
        }
        transition={{
          layout: { type: "spring", stiffness: 500, damping: 30 },
          scaleX: { duration: 0.24 },
        }}
      />
    </button>
  );
}

/** 平滑 SVG 进度环 + 滚动百分比 */
export function ProgressRing({ progress }: { progress: number }) {
  const reduced = useReducedMotion();
  const clamped = Math.max(0, Math.min(100, progress));
  const radius = 21;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - clamped / 100);

  return (
    <div className="progress-ring-svg-wrap">
      <svg className="progress-ring-svg" viewBox="0 0 49 49" aria-hidden="true">
        <circle
          className="progress-ring-track"
          cx="24.5"
          cy="24.5"
          r={radius}
          strokeWidth="4"
          fill="none"
        />
        <motion.circle
          className="progress-ring-value"
          cx="24.5"
          cy="24.5"
          r={radius}
          strokeWidth="4"
          fill="none"
          strokeLinecap="round"
          strokeDasharray={circumference}
          initial={false}
          animate={{ strokeDashoffset: dashOffset }}
          transition={
            reduced
              ? { duration: 0 }
              : { type: "spring", stiffness: 260, damping: 28 }
          }
          transform="rotate(-90 24.5 24.5)"
        />
      </svg>
      <span className="progress-ring-center">
        <RollingNumber value={clamped} />
        <small>%</small>
      </span>
    </div>
  );
}

/** Bencho Time scrubber 风格刻度尺滑窗：60/120fps 连续跟手拖拽、惯性回弹磁吸与数字模糊翻滚 */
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

  // 非拖拽状态下，如果外部数值变更（点击刻度/键盘/手动输入），平滑弹簧滑动到新位置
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
    if (!meta.moved && trackRef.current) {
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
    const v = staleMs > 70 ? 0 : meta.velocityX;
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
    const nextRawX = Math.min(maxX, Math.max(minX, stripX.get() - delta * 0.65));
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
    }
  };

  const commitDraft = () => {
    setEditing(false);
    const num = Number(draft);
    if (Number.isFinite(num) && num >= 0) {
      onChange(Math.min(10000, Math.max(0, Math.round(num * 10) / 10)));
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
        aria-valuenow={value}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onWheel={handleWheel}
        onKeyDown={handleKeyDown}
      >
        <motion.div className="bencho-ruler-strip" style={{ x: stripX }}>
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
