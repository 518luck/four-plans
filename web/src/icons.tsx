import { useEffect, useRef } from "react";
import { useReducedMotion } from "motion/react";
import type { IconHandle } from "@animateicons/react";
import { ActivityIcon } from "@animateicons/react/lucide/activity-icon";
import { ArchiveIcon } from "@animateicons/react/lucide/archive-icon";
import { ArrowRightIcon } from "@animateicons/react/lucide/arrow-right-icon";
import { BellIcon } from "@animateicons/react/lucide/bell-icon";
import { BookOpenIcon } from "@animateicons/react/lucide/book-open-icon";
import { BotIcon } from "@animateicons/react/lucide/bot-icon";
import { BrainIcon } from "@animateicons/react/lucide/brain-icon";
import { CalendarDaysIcon } from "@animateicons/react/lucide/calendar-days-icon";
import { ClockIcon } from "@animateicons/react/lucide/clock-icon";
import { ChartColumnIncreasingIcon } from "@animateicons/react/lucide/chart-column-increasing-icon";
import { ClipboardListIcon } from "@animateicons/react/lucide/clipboard-list-icon";
import { CpuIcon } from "@animateicons/react/lucide/cpu-icon";
import { DownloadIcon } from "@animateicons/react/lucide/download-icon";
import { EllipsisIcon } from "@animateicons/react/lucide/ellipsis-icon";
import { ExpandIcon } from "@animateicons/react/lucide/expand-icon";
import { FileTextIcon } from "@animateicons/react/lucide/file-text-icon";
import { FlagIcon } from "@animateicons/react/lucide/flag-icon";
import { HeartPulseIcon } from "@animateicons/react/lucide/heart-pulse-icon";
import { HouseIcon } from "@animateicons/react/lucide/house-icon";
import { LayersIcon } from "@animateicons/react/lucide/layers-icon";
import { LayoutGridIcon } from "@animateicons/react/lucide/layout-grid-icon";
import { MapPinIcon } from "@animateicons/react/lucide/map-pin-icon";
import { MapPinnedIcon } from "@animateicons/react/lucide/map-pinned-icon";
import { MessageCircleIcon } from "@animateicons/react/lucide/message-circle-icon";
import { MoonIcon } from "@animateicons/react/lucide/moon-icon";
import { PencilIcon } from "@animateicons/react/lucide/pencil-icon";
import { PiggyBankIcon } from "@animateicons/react/lucide/piggy-bank-icon";
import { PlusIcon } from "@animateicons/react/lucide/plus-icon";
import { ReceiptTextIcon } from "@animateicons/react/lucide/receipt-text-icon";
import { RotateCcwIcon } from "@animateicons/react/lucide/rotate-ccw-icon";
import { ScanIcon } from "@animateicons/react/lucide/scan-icon";
import { SettingsIcon } from "@animateicons/react/lucide/settings-icon";
import { ShieldCheckIcon } from "@animateicons/react/lucide/shield-check-icon";
import { ShrinkIcon } from "@animateicons/react/lucide/shrink-icon";
import { SlidersHorizontalIcon } from "@animateicons/react/lucide/sliders-horizontal-icon";
import { SunIcon } from "@animateicons/react/lucide/sun-icon";
import { TagsIcon } from "@animateicons/react/lucide/tags-icon";
import { TargetIcon } from "@animateicons/react/lucide/target-icon";
import { Trash2Icon } from "@animateicons/react/lucide/trash-2-icon";
import { UserRoundIcon } from "@animateicons/react/lucide/user-round-icon";
import { UsersIcon } from "@animateicons/react/lucide/users-icon";
import * as Static from "lucide-react";
import type { CSSProperties } from "react";
import type { LucideIcon, LucideProps } from "lucide-react";

// Keep the existing icon API while letting the containing control trigger motion.
function animatedIcon(Icon: typeof PlusIcon, Fallback: LucideIcon) {
  return function AnimatedIcon({
    size = 24,
    className,
    strokeWidth = 2,
    ...props
  }: LucideProps) {
    const host = useRef<HTMLSpanElement>(null);
    const handle = useRef<IconHandle>(null);
    const reduceMotion = useReducedMotion();
    useEffect(() => {
      if (reduceMotion) return;
      const trigger =
        host.current?.closest("button, .plan-card, .auth-mini, .rule-item") ||
        host.current;
      if (!trigger) return;
      const start = () => {
        if (trigger instanceof HTMLButtonElement && trigger.disabled) return;
        handle.current?.startAnimation();
      };
      const stop = () => handle.current?.stopAnimation();
      trigger.addEventListener("pointerenter", start);
      trigger.addEventListener("pointerleave", stop);
      trigger.addEventListener("pointerdown", start);
      trigger.addEventListener("focusin", start);
      trigger.addEventListener("focusout", stop);
      return () => {
        trigger.removeEventListener("pointerenter", start);
        trigger.removeEventListener("pointerleave", stop);
        trigger.removeEventListener("pointerdown", start);
        trigger.removeEventListener("focusin", start);
        trigger.removeEventListener("focusout", stop);
      };
    }, [reduceMotion]);
    const pixels =
      typeof size === "number" ? size : Number.parseFloat(size) || 24;
    return (
      <span
        ref={host}
        className={`animated-icon-slot ${className || ""}`}
        aria-hidden="true"
        style={
          {
            width: pixels,
            height: pixels,
            "--icon-stroke-width": strokeWidth,
          } as CSSProperties
        }
      >
        {reduceMotion ? (
          <Fallback {...props} size={pixels} strokeWidth={strokeWidth} />
        ) : (
          <Icon
            ref={handle}
            size={pixels}
            color={props.color}
            duration={0.7}
            className="animated-icon"
          />
        )}
      </span>
    );
  };
}

export const Activity = animatedIcon(ActivityIcon, Static.Activity);
export const Archive = animatedIcon(ArchiveIcon, Static.Archive);
export const ArrowDownToLine = animatedIcon(
  DownloadIcon,
  Static.ArrowDownToLine,
);
export const ArrowRight = animatedIcon(ArrowRightIcon, Static.ArrowRight);
export const Bell = animatedIcon(BellIcon, Static.Bell);
export const BookOpen = animatedIcon(BookOpenIcon, Static.BookOpen);
export const Bot = animatedIcon(BotIcon, Static.Bot);
export const Brain = animatedIcon(BrainIcon, Static.Brain);
export const CalendarDays = animatedIcon(CalendarDaysIcon, Static.CalendarDays);
export const Clock3 = animatedIcon(ClockIcon, Static.Clock3);
export const ChartColumnIncreasing = animatedIcon(
  ChartColumnIncreasingIcon,
  Static.ChartColumnIncreasing,
);
export const ClipboardList = animatedIcon(
  ClipboardListIcon,
  Static.ClipboardList,
);
export const Cpu = animatedIcon(CpuIcon, Static.Cpu);
export const Ellipsis = animatedIcon(EllipsisIcon, Static.Ellipsis);
export const FileText = animatedIcon(FileTextIcon, Static.FileText);
export const Flag = animatedIcon(FlagIcon, Static.Flag);
export const Focus = animatedIcon(ScanIcon, Static.Focus);
export const HeartPulse = animatedIcon(HeartPulseIcon, Static.HeartPulse);
export const House = animatedIcon(HouseIcon, Static.House);
export const Layers = animatedIcon(LayersIcon, Static.Layers);
export const LayoutGrid = animatedIcon(LayoutGridIcon, Static.LayoutGrid);
export const MapPin = animatedIcon(MapPinIcon, Static.MapPin);
export const MapPinned = animatedIcon(MapPinnedIcon, Static.MapPinned);
export const Maximize2 = animatedIcon(ExpandIcon, Static.Maximize2);
export const MessageCircle = animatedIcon(
  MessageCircleIcon,
  Static.MessageCircle,
);
export const Minimize2 = animatedIcon(ShrinkIcon, Static.Minimize2);
export const Moon = animatedIcon(MoonIcon, Static.Moon);
export const Pencil = animatedIcon(PencilIcon, Static.Pencil);
export const PiggyBank = animatedIcon(PiggyBankIcon, Static.PiggyBank);
export const Plus = animatedIcon(PlusIcon, Static.Plus);
export const ReceiptText = animatedIcon(ReceiptTextIcon, Static.ReceiptText);
export const RotateCcw = animatedIcon(RotateCcwIcon, Static.RotateCcw);
export const Settings = animatedIcon(SettingsIcon, Static.Settings);
export const ShieldCheck = animatedIcon(ShieldCheckIcon, Static.ShieldCheck);
export const SlidersHorizontal = animatedIcon(
  SlidersHorizontalIcon,
  Static.SlidersHorizontal,
);
export const Sun = animatedIcon(SunIcon, Static.Sun);
export const Tags = animatedIcon(TagsIcon, Static.Tags);
export const Target = animatedIcon(TargetIcon, Static.Target);
export const Trash2 = animatedIcon(Trash2Icon, Static.Trash2);
export const UserRound = animatedIcon(UserRoundIcon, Static.UserRound);
export const Users = animatedIcon(UsersIcon, Static.Users);

const arrowTrack =
  "M5 8a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3Z";

export function RecurringIcon({ size = 24 }: { size?: number }) {
  const ref = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const icon = ref.current;
    const button = icon?.closest("button");
    if (!icon || !button) return;

    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let travel = 0;
    const advance = () => {
      if (
        reducedMotion.matches ||
        button.disabled ||
        icon.getAnimations({ subtree: true }).length
      )
        return;
      travel += 50;
      icon.style.setProperty("--arrow-travel", String(travel));
    };
    button.addEventListener("pointerenter", advance);
    button.addEventListener("pointerdown", advance);
    button.addEventListener("focus", advance);
    return () => {
      button.removeEventListener("pointerenter", advance);
      button.removeEventListener("pointerdown", advance);
      button.removeEventListener("focus", advance);
    };
  }, []);
  return (
    <svg
      ref={ref}
      className="recurring-icon"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {/* Each dash ends at an arrowhead. Both advance half of the same track. */}
      <path
        d={arrowTrack}
        pathLength="100"
        strokeDasharray="34 16"
        style={{ strokeDashoffset: "calc(34 - var(--arrow-travel, 0))" }}
      />
      {[0, 50].map((start) => (
        <path
          key={start}
          d="m-3-3 3 3-3 3"
          style={{
            offsetPath: `path('${arrowTrack}')`,
            offsetAnchor: "0px 0px",
            offsetDistance: `calc((${start} + var(--arrow-travel, 0)) * 1%)`,
          }}
        />
      ))}
    </svg>
  );
}
