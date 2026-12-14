import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  BookOpen,
  BotMessageSquare,
  CalendarDays,
  CigaretteOff,
  CircleHelp,
  ClipboardList,
  Ellipsis,
  FolderOpen,
  HeartPulse,
  Layers,
  LogOut,
  MapPin,
  MapPinned,
  Menu,
  PiggyBank,
  Settings2,
  Tags,
  UserRound,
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
  ["review", "回收站", FolderOpen],
  ["tags", "标签管理", Tags],
] as const;
export const otherNavigation = [
  ["quit", "戒烟追踪", CigaretteOff],
  ["diary", "我的日记", BookOpen],
  ["life-map", "人生地图", MapPinned],
  ["savings", "攒钱", PiggyBank],
] as const;
export const otherNavigationPlaceholders = [["健康", HeartPulse]] as const;
export const quitFollowupsNavigation = [
  "quit-followups",
  "回访记录",
  ClipboardList,
] as const;
export const placesNavigation = [
  "life-map-places",
  "我的地点",
  MapPin,
] as const;
export const calendarNavigation = [
  "life-map-calendar",
  "节日日历",
  CalendarDays,
] as const;
export const sceneryNavigation = ["life-map-assets", "素材库", Layers] as const;
export const navigation = [
  chat,
  ...workspaceNavigation,
  ...otherNavigation,
  quitFollowupsNavigation,
  calendarNavigation,
  sceneryNavigation,
  placesNavigation,
  settings,
] as const;
export type View = (typeof navigation)[number][0];
export type QuitView = "quit" | (typeof quitFollowupsNavigation)[0];

export function isQuitView(view: View): view is QuitView {
  return view === "quit" || view === quitFollowupsNavigation[0];
}

export function isOtherView(view: View) {
  return (
    view === calendarNavigation[0] ||
    view === placesNavigation[0] ||
    view === sceneryNavigation[0] ||
    view === quitFollowupsNavigation[0] ||
    otherNavigation.some(([key]) => key === view)
  );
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
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            className="mobile-navigation-toggle"
            aria-label="主导航"
          />
        }
      >
        <Menu data-icon="inline-start" /> 导航
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="start"
        className="min-w-44"
        aria-label="主导航"
      >
        <DropdownMenuGroup>
          {mobileNavigation.map(([key, label, Icon]) => {
            const active = key === "other" ? isOtherView(view) : view === key;
            const destination =
              key === "other" ? (active ? view : "quit") : key;
            return (
              <DropdownMenuItem
                key={key}
                aria-current={active ? "page" : undefined}
                onClick={() => onNavigate(destination)}
              >
                <Icon /> {label}
              </DropdownMenuItem>
            );
          })}
          <DropdownMenuItem onClick={onShowRules}>
            <CircleHelp /> 使用规则
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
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
  return (
    <nav className="sidebar-quick-rail" aria-label="快捷导航">
      {shortcutNavigation.map(([key, label, Icon]) => {
        const active = key === "other" ? isOtherView(view) : view === key;
        const destination = key === "other" ? (active ? view : "quit") : key;
        return (
          <Button
            variant="ghost"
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
          </Button>
        );
      })}
      <div className="quick-rail-tools">
        <Button
          variant="ghost"
          type="button"
          className="quick-rail-button quick-rail-help"
          aria-label="查看使用规则"
          title="使用规则"
          onClick={onShowRules}
        >
          <CircleHelp size={19} aria-hidden="true" />
        </Button>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                className="quick-rail-button quick-rail-account"
                aria-label="账号"
                title={user.displayName || user.username}
              />
            }
          >
            <AccountAvatar user={user} />
          </DropdownMenuTrigger>
          <DropdownMenuContent side="right" align="end" aria-label="账号操作">
            <DropdownMenuGroup>
              <DropdownMenuLabel>
                {user.displayName || user.username}
              </DropdownMenuLabel>
              <DropdownMenuItem onClick={onOpenProfile}>
                <UserRound /> 个人资料
              </DropdownMenuItem>
              <DropdownMenuItem onClick={onLogout}>
                <LogOut /> 退出登录
              </DropdownMenuItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </nav>
  );
}
