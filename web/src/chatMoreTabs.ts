import {
  Clock3,
  Package,
  Plug,
  Puzzle,
  Radar,
  RefreshCw,
  Smile,
  Sparkles,
  UserRound,
  Wrench,
} from "lucide-react";

const pluginTabs = [
  { id: "mcp", name: "MCP", icon: Plug },
  { id: "skills", name: "技能", icon: Sparkles },
  { id: "extensions", name: "扩展", icon: Puzzle },
  { id: "schedule", name: "定时任务", icon: Clock3 },
  { id: "roles", name: "角色", icon: UserRound },
  { id: "personalities", name: "性格", icon: Smile },
] as const;

const capabilityTabs = [
  { id: "tools", name: "工具", icon: Wrench },
  { id: "context", name: "感知范围", icon: Radar },
  { id: "agent-loop", name: "Agent 循环", icon: RefreshCw },
  { id: "runtime-plugins", name: "运行时插件", icon: Package },
] as const;

export const moreGroups = [
  { id: "plugins", label: "插件", tabs: pluginTabs },
  { id: "capabilities", label: "能力", tabs: capabilityTabs },
] as const;

export type MoreGroup = (typeof moreGroups)[number];
export type ChatMoreTab = MoreGroup["tabs"][number]["id"];

export function moreGroupFor(tab: ChatMoreTab) {
  return moreGroups.find((entry) =>
    entry.tabs.some((item) => item.id === tab),
  )!;
}

export function chatMoreTabName(tab: ChatMoreTab) {
  return moreGroupFor(tab).tabs.find((item) => item.id === tab)!.name;
}
