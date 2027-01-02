import {
  BookOpen,
  CalendarCheck,
  CalendarClock,
  CalendarPlus,
  CigaretteOff,
  FileSearch,
  Files,
  History,
  ListTree,
  Minimize2,
  Plug,
  Settings,
  ShieldCheck,
  Terminal,
  TextCursorInput,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { boardTools, type BoardToolName } from "../../shared/boardTools";
import { boardCatalog } from "./boardToolCatalog";

// Display names come from the tool call record (the catalog label captured
// when the call ran). These icons and fallback names only cover the tools page
// without icons and legacy records that predate the recorded label.
const boardIcons = new Map<string, LucideIcon>(
  boardCatalog.map(({ name, details }) => [name, details.Icon]),
);

const toolIcons = new Map<string, LucideIcon>([
  ["read_plans", CalendarCheck],
  ["create_plan", CalendarPlus],
  ["read_history", History],
  ["propose_reschedule", CalendarClock],
  ["read_quit_summary", CigaretteOff],
  ["ls", Files],
  ["grep", FileSearch],
  ["read", BookOpen],
  ["skill", Settings],
  ["load_skill", Settings],
  ["run_skill", Terminal],
  ["tool_summary", ListTree],
  ["watchdog", ShieldCheck],
  ["compact_context", Minimize2],
  ["generate_title", TextCursorInput],
]);

const fallbackTitles = new Map<string, string>([
  ["ls", "列出附件"],
  ["grep", "搜索附件"],
  ["read", "读取附件"],
  ["skill", "加载技能"],
  ["load_skill", "加载技能"],
  ["run_skill", "运行沙盒命令"],
  ["read_plans", "查看近期计划"],
  ["create_plan", "创建计划"],
  ["read_quit_summary", "查看戒烟进度"],
  ["read_history", "检索历史"],
  ["propose_reschedule", "拟定改期草案"],
]);

export function toolIcon(toolName: string): LucideIcon {
  return (
    boardIcons.get(toolName) ??
    toolIcons.get(toolName) ??
    (toolName.startsWith("mcp__") ? Plug : Wrench)
  );
}

// [display name, icon] for one call. The recorded catalog label wins; unknown
// tools keep their wire name so the row still says what was called.
export function toolAction(
  toolName: string,
  skillName?: string,
  label?: string,
): [string, LucideIcon] {
  const recorded = label?.trim();
  const icon = toolIcon(toolName);
  if (toolName === "skill" || toolName === "load_skill")
    return [recorded || "加载技能", icon];
  if (toolName === "run_skill")
    return [skillName ? "运行技能" : recorded || "运行沙盒命令", icon];
  if (Object.hasOwn(boardTools, toolName))
    return [recorded || boardTools[toolName as BoardToolName].label, icon];
  if (toolName.startsWith("mcp__")) return [recorded || "调用 MCP 工具", icon];
  return [
    recorded || fallbackTitles.get(toolName) || `工具调用 · ${toolName}`,
    icon,
  ];
}
