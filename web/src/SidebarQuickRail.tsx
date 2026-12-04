import { useId, useRef } from "react";
import {
  BotMessageSquare,
  CigaretteOff,
  CircleHelp,
  FolderOpen,
  LogOut,
  Settings2,
  UserRound,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { AccountUser } from "../../shared/contracts";
import AccountAvatar from "./AccountAvatar";
import { ChartColumnIncreasing, LayoutGrid, RecurringIcon } from "./icons";

export const navigation = [
  ["chat", "AI 聊天", BotMessageSquare],
  ["board", "计划总览", LayoutGrid],
  ["statistics", "计划统计", ChartColumnIncreasing],
  ["recurring", "持久计划", RecurringIcon],
  ["review", "找回计划", FolderOpen],
  ["quit", "戒烟追踪", CigaretteOff],
  ["settings", "个人设置", Settings2],
] as const;
export type View = (typeof navigation)[number][0];
const shortcutNavigation = ["board", "chat", "settings"].flatMap((view) =>
  navigation.filter(([key]) => key === view),
);
export const workspaceNavigation = navigation.filter(
  ([key]) => key !== "chat" && key !== "settings",
);

export default function SidebarQuickRail({
  view,
  user,
  onNavigate,
  onShowRules,
  onOpenProfile,
  onLogout,
}: {
  view: View;
  user: AccountUser;
  onNavigate: (view: View) => void;
  onShowRules: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
}) {
  const reduced = useReducedMotion();
  const accountId = useId();
  const accountPopover = useRef<HTMLDivElement>(null);
  return (
    <nav className="sidebar-quick-rail" aria-label="快捷导航">
      {shortcutNavigation.map(([key, label, Icon]) => (
        <button
          key={key}
          type="button"
          className="quick-rail-button"
          aria-label={label}
          aria-current={view === key ? "page" : undefined}
          title={label}
          onClick={() => onNavigate(key)}
        >
          {view === key && (
            <motion.span
              aria-hidden="true"
              className="quick-rail-pill"
              layoutId={reduced ? undefined : "quick-rail-active-pill"}
              transition={{
                type: "tween",
                duration: 0.22,
                ease: "easeOut",
              }}
            />
          )}
          <Icon size={19} aria-hidden="true" />
        </button>
      ))}
      <div className="quick-rail-tools">
        <button
          type="button"
          className="quick-rail-button quick-rail-help"
          aria-label="查看使用规则"
          title="使用规则"
          onClick={onShowRules}
        >
          <CircleHelp size={19} aria-hidden="true" />
        </button>
        <button
          type="button"
          className="quick-rail-button quick-rail-account"
          aria-label="账号"
          title={user.displayName || user.username}
          aria-haspopup="dialog"
          popoverTarget={accountId}
        >
          <AccountAvatar user={user} />
        </button>
        <div
          ref={accountPopover}
          id={accountId}
          className="quick-rail-account-popover"
          popover="auto"
          role="dialog"
          aria-label="账号操作"
          onToggle={(event) => {
            if (event.newState === "open")
              event.currentTarget.querySelector("button")?.focus();
          }}
        >
          <strong>{user.displayName || user.username}</strong>
          <button
            type="button"
            onClick={() => {
              accountPopover.current?.hidePopover();
              onOpenProfile();
            }}
          >
            <UserRound size={15} aria-hidden="true" /> 个人资料
          </button>
          <button
            type="button"
            onClick={() => {
              accountPopover.current?.hidePopover();
              onLogout();
            }}
          >
            <LogOut size={15} aria-hidden="true" /> 退出登录
          </button>
        </div>
      </div>
    </nav>
  );
}
