import {
  useEffect,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { motion, useReducedMotion } from "motion/react";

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
export function ProgressRing({
  progress,
  children,
}: {
  progress: number;
  children?: ReactNode;
}) {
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
        {children ?? (
          <>
            <RollingNumber value={clamped} />
            <small>%</small>
          </>
        )}
      </span>
    </div>
  );
}
