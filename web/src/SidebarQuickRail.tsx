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
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { CigaretteOff, CircleHelp, LogOut, Menu } from "lucide-react";
import { motion, useReducedMotion } from "motion/react";
import type { ReactElement } from "react";
import type { AccountUser } from "../../shared/contracts";
import AccountAvatar from "./AccountAvatar";
import {
  Archive,
  Bot,
  BookOpen,
  Brain,
  CalendarDays,
  ChartColumnIncreasing,
  ClipboardList,
  Ellipsis,
  HeartPulse,
  House,
  Layers,
  LayoutGrid,
  MapPin,
  MapPinned,
  Moon,
  PiggyBank,
  ReceiptText,
  RecurringIcon,
  Settings,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Tags,
  UserRound,
  Users,
} from "./icons";
import type { useThemePreferences } from "./useThemePreferences";

const chat = ["chat", "AI 聊天", Bot] as const;
const health = ["health", "健康", HeartPulse] as const;
const other = ["other", "其他", Ellipsis] as const;
const blog = ["blog", "博客", BookOpen] as const;
const settings = ["settings", "个人设置", SlidersHorizontal] as const;
export const workspaceNavigation = [
  ["board", "计划总览", LayoutGrid],
  ["statistics", "计划统计", ChartColumnIncreasing],
  ["recurring", "持久计划", RecurringIcon],
  ["review", "搁置箱", Archive],
  ["tags", "标签管理", Tags],
] as const;
export const healthSections = [
  ["health-physical", "身体健康", HeartPulse],
  ["health-mental", "心理健康", Brain],
  ["health-social", "社会健康", Users],
  ["health-life", "生活保障", ShieldCheck],
] as const;
export const healthNavigation = [
  ["health", "每日健康", House],
  ...healthSections,
] as const;
export const quitNavigation = [
  ["quit", "戒烟追踪", CigaretteOff],
  ["quit-followups", "回访记录", ClipboardList],
] as const;
export const otherNavigation = [
  ["diary", "我的日记", BookOpen],
  ["life-map", "人生地图", MapPinned],
  ["savings", "攒钱", PiggyBank],
] as const;
export const otherNavigationChildren = {
  diary: [],
  "life-map": [
    ["life-map-calendar", "节日日历", CalendarDays],
    ["life-map-assets", "素材库", Layers],
    ["life-map-places", "我的地点", MapPin],
  ],
  savings: [
    ["savings-ledger", "收支明细", ReceiptText],
    ["savings-settings", "设置", Settings],
  ],
} as const;
const otherViews = [
  ...otherNavigation,
  ...Object.values(otherNavigationChildren).flat(),
];
export const navigation = [
  chat,
  ...workspaceNavigation,
  ...healthNavigation,
  ...quitNavigation,
  ...otherViews,
  blog,
  settings,
] as const;
export type View = (typeof navigation)[number][0];
export type SavingsView =
  "savings" | (typeof otherNavigationChildren.savings)[number][0];
export type HealthView = (typeof healthNavigation)[number][0];
export type QuitView = (typeof quitNavigation)[number][0];

export function viewHash(view: View) {
  return view === "board" ? "" : `#${view}`;
}

export function viewFromHash(hash: string): View {
  return navigation.find(([key]) => viewHash(key) === hash)?.[0] ?? "board";
}

export function isHealthView(view: View): view is HealthView {
  return healthNavigation.some(([key]) => key === view);
}

export function isQuitView(view: View): view is QuitView {
  return view === "quit" || view === "quit-followups";
}

export function inHealthSection(view: View) {
  return isHealthView(view) || isQuitView(view);
}

export function isOtherView(view: View) {
  return otherViews.some(([key]) => key === view);
}
const shortcutNavigation = [
  workspaceNavigation[0],
  chat,
  health,
  other,
  blog,
  settings,
] as const;

const mobileNavigation = [
  ...workspaceNavigation,
  chat,
  health,
  other,
  blog,
  settings,
];

function shortcut(key: View | "other", view: View) {
  if (key === "other") {
    const active = isOtherView(view);
    return { active, destination: active ? view : otherNavigation[0][0] };
  }
  const active = key === "health" ? inHealthSection(view) : key === view;
  return { active, destination: key };
}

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
            const { active, destination } = shortcut(key, view);
            return (
              <DropdownMenuItem
                key={key}
                aria-current={active ? "page" : undefined}
                onClick={() => onNavigate(destination)}
              >
                <Icon size={16} /> {label}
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

function RailTooltip({
  label,
  children,
}: {
  label: string;
  children: ReactElement;
}) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent
        side="right"
        sideOffset={9}
        className="flex px-2 py-1 shadow-md"
      >
        {label}
      </TooltipContent>
    </Tooltip>
  );
}

export default function SidebarQuickRail({
  view,
  user,
  appearance: { theme, chooseTheme },
  onNavigate,
  onShowRules,
  onOpenProfile,
  onLogout,
}: {
  view: View;
  user: AccountUser;
  appearance: ReturnType<typeof useThemePreferences>;
  onNavigate: (view: View) => void;
  onShowRules: () => void;
  onOpenProfile: () => void;
  onLogout: () => void;
}) {
  const reduced = useReducedMotion();
  const [nextTheme, themeLabel, ThemeIcon] =
    theme === "dark"
      ? (["light", "切换到浅色", Sun] as const)
      : (["dark", "切换到深色", Moon] as const);
  return (
    <TooltipProvider delay={250}>
      <nav className="sidebar-quick-rail" aria-label="快捷导航">
        {shortcutNavigation.map(([key, label, Icon]) => {
          const { active, destination } = shortcut(key, view);
          return (
            <RailTooltip key={key} label={label}>
              <Button
                variant="ghost"
                type="button"
                className="quick-rail-button"
                aria-label={label}
                aria-current={
                  active ? (key === view ? "page" : "true") : undefined
                }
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
            </RailTooltip>
          );
        })}
        <div className="quick-rail-tools">
          <RailTooltip label="使用规则">
            <Button
              variant="ghost"
              type="button"
              className="quick-rail-button quick-rail-help"
              aria-label="查看使用规则"
              onClick={onShowRules}
            >
              <CircleHelp size={19} aria-hidden="true" />
            </Button>
          </RailTooltip>
          <DropdownMenu>
            <RailTooltip label={user.displayName || user.username}>
              <DropdownMenuTrigger
                render={
                  <Button
                    variant="ghost"
                    className="quick-rail-button quick-rail-account"
                    aria-label="账号"
                  />
                }
              >
                <AccountAvatar user={user} />
              </DropdownMenuTrigger>
            </RailTooltip>
            <DropdownMenuContent side="right" align="end" aria-label="账号操作">
              <DropdownMenuGroup>
                <DropdownMenuLabel>
                  {user.displayName || user.username}
                </DropdownMenuLabel>
                <DropdownMenuItem onClick={onOpenProfile}>
                  <UserRound size={16} /> 个人资料
                </DropdownMenuItem>
                <DropdownMenuItem
                  onClick={(event) => chooseTheme(event, nextTheme)}
                >
                  <ThemeIcon size={16} /> {themeLabel}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={onLogout}>
                  <LogOut /> 退出登录
                </DropdownMenuItem>
              </DropdownMenuGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </nav>
    </TooltipProvider>
  );
}
