import { useId, useRef } from "react";
import {
  BookOpen,
  BotMessageSquare,
  CigaretteOff,
  CircleHelp,
  ClipboardList,
  Ellipsis,
  FolderOpen,
  LogOut,
  MapPinned,
  Menu,
  PiggyBank,
  Settings2,
  UserRound,
  Wallet,
} from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { AccountUser } from "../../shared/contracts";
import AccountAvatar from "./AccountAvatar";
import { ChartColumnIncreasing, LayoutGrid, RecurringIcon } from "./icons";

const chat = ["chat", "AI 聊天", BotMessageSquare] as const;
const other = ["other", "其他", Ellipsis] as const;
const settings = ["settings", "个人设置", Settings2] as const;
export const workspaceNavigation = [
  ["board", "计划总览", LayoutGrid],
  ["statistics", "计划统计", ChartColumnIncreasing],
  ["recurring", "持久计划", RecurringIcon],
  ["review", "找回计划", FolderOpen],
] as const;
export const otherNavigation = [
  ["quit", "戒烟追踪", CigaretteOff],
  ["diary", "我的日记", BookOpen],
] as const;
export const otherNavigationPlaceholders = [
  ["人生地图", MapPinned],
  ["攒钱", PiggyBank],
  ["工资", Wallet],
] as const;
export const quitFollowupsNavigation = [
  "quit-followups",
  "回访记录",
  ClipboardList,
] as const;
export const navigation = [
  chat,
  ...workspaceNavigation,
  ...otherNavigation,
  quitFollowupsNavigation,
  settings,
] as const;
export type View = (typeof navigation)[number][0];
export type QuitView = "quit" | (typeof quitFollowupsNavigation)[0];

export function isQuitView(view: View): view is QuitView {
  return view === "quit" || view === quitFollowupsNavigation[0];
}

export function isOtherView(view: View) {
  return isQuitView(view) || view === "diary";
}
const shortcutNavigation = [
  workspaceNavigation[0],
  chat,
  other,
  settings,
] as const;

const mobileNavigation = [...workspaceNavigation, chat, other, settings];

export function MobileWorkspaceNavigation({
  view,
  onNavigate,
  onShowRules,
}: {
  view: View;
  onNavigate: (view: View) => void;
  onShowRules: () => void;
}) {
  const id = useId();
  const popover = useRef<HTMLElement>(null);

  return (
    <>
      <button
        type="button"
        className="mobile-navigation-toggle"
        popoverTarget={id}
      >
        <Menu size={18} aria-hidden="true" /> 导航
      </button>
      <nav
        id={id}
        ref={popover}
        className="mobile-navigation"
        popover="auto"
        aria-label="主导航"
      >
        {mobileNavigation.map(([key, label, Icon]) => {
          const active = key === "other" ? isOtherView(view) : view === key;
          const destination = key === "other" ? (active ? view : "quit") : key;
          return (
            <button
              key={key}
              type="button"
              className="nav-item"
              aria-current={
                active ? (key === "other" ? "true" : "page") : undefined
              }
              onClick={() => {
                popover.current?.hidePopover();
                onNavigate(destination);
              }}
            >
              <Icon size={18} aria-hidden="true" /> {label}
            </button>
          );
        })}
        <button
          type="button"
          className="nav-item"
          onClick={() => {
            popover.current?.hidePopover();
            onShowRules();
          }}
        >
          <CircleHelp size={18} aria-hidden="true" /> 使用规则
        </button>
      </nav>
    </>
  );
}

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
      {shortcutNavigation.map(([key, label, Icon]) => {
        const active = key === "other" ? isOtherView(view) : view === key;
        const destination = key === "other" ? (active ? view : "quit") : key;
        return (
          <button
            key={key}
            type="button"
            className="quick-rail-button"
            aria-label={label}
            aria-current={
              active ? (key === "other" ? "true" : "page") : undefined
            }
            title={label}
            onClick={() => onNavigate(destination)}
          >
            {active && (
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
        );
      })}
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
