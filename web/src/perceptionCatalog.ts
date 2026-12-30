import type { AiChatSkillSummary, AiChatTool } from "../../shared/contracts";
import type { McpConfig } from "../../shared/mcpConfig.mts";
import { reminderExtension } from "./FeishuReminderExtension";
import { diaryExtensions, mascotExtensions } from "./MascotExtensions";
import { adviceExtension } from "./QuitAdviceExtension";
import { matchesCatalog } from "./chatCatalog";
import { builtinSkills, filterBuiltinSkills } from "./skillCatalog";

export type PerceptionOption = {
  id: string;
  title: string;
  group: string;
  description?: string;
  disabled?: boolean;
};

export function matchesPerception(search: string, item: PerceptionOption) {
  if (item.id.startsWith("builtin:"))
    return (
      filterBuiltinSkills(search).some(
        ({ name }) => item.id === `builtin:${name}`,
      ) || matchesCatalog(search, item.id)
    );
  return matchesCatalog(
    search,
    item.id,
    item.title,
    item.group,
    item.description ?? "",
    item.id === "context:runtime" ? "Runtime Context" : "",
    item.id.startsWith("skill:") ? "User Skills" : "",
  );
}

const userExtensions = {
  feishu_reminder: reminderExtension,
  quit_advice: adviceExtension,
  ...mascotExtensions,
};

export function perceptionCatalog(
  skills: AiChatSkillSummary[],
  tools: AiChatTool[],
  mcp: McpConfig,
): PerceptionOption[] {
  const servers = Object.entries(mcp.mcpServers);
  const serverLabels = servers.map(
    ([key, server]) => server.displayName || key,
  );
  const builtins: PerceptionOption[] = [];
  const extensions: PerceptionOption[] = [];
  for (const { name, label, description, mode, extension, fixed } of tools) {
    if (fixed) continue;
    const target = extension ? extensions : builtins;
    target.push({
      id: extension ? `extension:${name}` : `tool:${name}`,
      title: label,
      group: extension ? "系统扩展" : "内置工具",
      description,
      disabled: mode === "off",
    });
  }
  return [
    ...builtinSkills.map(({ name, title, description }) => ({
      id: `builtin:${name}`,
      title,
      group: "内置技能",
      description,
    })),
    ...skills.map(({ name, description, enabled }) => ({
      id: `skill:${name}`,
      title: name,
      group: "用户技能",
      description,
      disabled: enabled === false,
    })),
    ...builtins,
    ...servers.map(([name, server], index) => ({
      id: `mcp:${name}`,
      title:
        serverLabels.indexOf(serverLabels[index]) ===
        serverLabels.lastIndexOf(serverLabels[index])
          ? serverLabels[index]
          : `${serverLabels[index]}（${name}）`,
      group: "MCP 服务",
      disabled: "url" in server ? server.enabled === false : undefined,
    })),
    ...Object.entries(userExtensions).map(([name, { title, description }]) => ({
      id: `extension:${name}`,
      title,
      group: "用户扩展",
      description,
    })),
    ...extensions,
    ...diaryExtensions.map(({ field, label, description }) => ({
      id: `extension:${field}`,
      title: label,
      group: "系统扩展",
      description,
    })),
    {
      id: "context:runtime",
      title: "运行时上下文",
      group: "上下文",
      description: "提问时所在的页面和北京时间。",
    },
  ];
}
