import { ChevronRight } from "lucide-react";
import type { AiChatTool } from "../../shared/contracts";
import { isActiveMcpServer } from "../../shared/mcpConfig.mts";
import { productSkillName } from "../../shared/systemSkills";
import { Button } from "@/components/ui/button";
import Modal from "./Modal";
import ChatToolDefinition, { isBuiltInTool } from "./ChatToolDefinition";
import { toolDetails, toolStatus } from "./AiChatToolsPanel";
import { diaryExtensions, mascotExtensions } from "./MascotExtensions";
import { reminderExtension } from "./FeishuReminderExtension";
import { adviceExtension } from "./QuitAdviceExtension";
import {
  loopCategories,
  loopPoints,
  loopStages,
  type LoopPoint,
} from "./agentLoopPositions";
import { searchMcpServers } from "./chatCatalog";
import { builtinSkills } from "./skillCatalog";
import type {
  McpCatalog,
  SkillCatalog,
  useToolCatalog,
} from "./useChatCatalog";

type Catalogs = {
  tools: ReturnType<typeof useToolCatalog>;
  skills: SkillCatalog;
  mcp: McpCatalog;
};

export default function AgentLoopCatalog({
  point,
  onSelect,
  ...catalogs
}: Catalogs & {
  point: LoopPoint;
  onSelect: (point: LoopPoint | null) => void;
}) {
  const { category, stage } = point;
  const { name, icon: Icon } = loopCategories[category];
  return (
    <Modal
      title={`${name} · ${loopStages[stage]}`}
      onClose={() => onSelect(null)}
      fixedHeight={category === "tool" || category === "skill"}
    >
      <div className="modal-body px-5 py-4 leading-relaxed wrap-anywhere sm:px-6">
        <div
          role="group"
          aria-label="查看接入位置"
          className="flex flex-wrap gap-1.5"
        >
          {loopPoints
            .filter((p) => p.category === category)
            .map((p) => (
              <Button
                key={p.stage}
                size="sm"
                variant={stage === p.stage ? "default" : "outline"}
                aria-pressed={stage === p.stage}
                onClick={() => onSelect(p)}
              >
                {loopStages[p.stage]}
              </Button>
            ))}
        </div>
        <div className="my-4 rounded-lg bg-muted px-4 py-3" aria-live="polite">
          <h3 className="mb-1 flex items-center gap-2 font-semibold text-primary">
            <Icon aria-hidden="true" className="size-4" />
            {point.label}
          </h3>
          <p>{point.detail}</p>
        </div>
        <CatalogContent point={point} {...catalogs} />
      </div>
    </Modal>
  );
}

function CatalogContent({
  point,
  tools,
  skills,
  mcp,
}: Catalogs & { point: LoopPoint }) {
  const { category, stage } = point;
  if (stage === "outside") return <OutsideExtensions />;
  if (category === "skill" && skills.items)
    return <SkillList items={skills.items} />;
  if (category === "mcp" && mcp.items) return <McpList config={mcp.items} />;
  if (category === "tool" && tools.items)
    return <ToolList items={tools.items} />;
  if (category === "extension" && tools.items)
    return <ChatExtensions items={tools.items} stage={stage} />;

  const catalog =
    category === "skill" ? skills : category === "mcp" ? mcp : tools;
  if (!catalog.loadError) return <p role="status">正在读取目录…</p>;
  return (
    <div role="alert">
      目录读取失败。{" "}
      <Button variant="outline" size="sm" onClick={catalog.retry}>
        重试
      </Button>
    </div>
  );
}

function Entry({
  title,
  id,
  status,
  description,
}: {
  title: string;
  id?: string;
  status: string;
  description: string;
}) {
  return (
    <div className="grid gap-1 border-b border-border py-3 last:border-0">
      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <strong className="font-semibold">{title}</strong>
        {id && id !== title && (
          <code className="text-xs text-muted-foreground">{id}</code>
        )}
        <span className="ml-auto text-xs text-secondary-foreground">
          {status}
        </span>
      </div>
      <p className="text-[13px] text-secondary-foreground">{description}</p>
    </div>
  );
}

function ToolList({ items }: { items: AiChatTool[] }) {
  const tools = items.filter((t) => !t.extension);
  return (
    <>
      <div className="mb-2 text-xs text-muted-foreground">
        共 {tools.length} 项 ·
        展开查看调用条件、参数和返回值。可用范围取决于对话场景和权限。
      </div>
      {tools.map((tool) => {
        const { name, label, mode } = tool;
        const details = toolDetails[name];
        const requirement = toolStatus(tool, items);
        return (
          <details
            key={name}
            className="group border-b border-border last:border-0"
          >
            <summary className="flex cursor-pointer items-center gap-2 py-3 hover:text-primary">
              <ChevronRight
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground group-open:rotate-90"
              />
              <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                <strong className="font-medium">{label}</strong>
                <code className="text-xs text-muted-foreground">{name}</code>
              </span>
              <span className="ml-auto shrink-0 text-xs text-secondary-foreground">
                {mode === "off"
                  ? "已关闭"
                  : requirement
                    ? "需先开启其他工具"
                    : "按需调用"}
              </span>
            </summary>
            <div className="grid gap-2 pb-4 text-[13px]">
              {requirement && <strong>{requirement}</strong>}
              <p>{details?.scope ?? tool.description}</p>
              <p className="text-secondary-foreground">{details?.condition}</p>
              {isBuiltInTool(name) && <ChatToolDefinition name={name} />}
            </div>
          </details>
        );
      })}
    </>
  );
}

function SkillList({ items }: { items: NonNullable<SkillCatalog["items"]> }) {
  return (
    <>
      <p className="text-xs text-muted-foreground">
        内置技能 · 产品手册需允许结合上下文，办公技能需有执行沙盒。
      </p>
      {builtinSkills.map((skill) => (
        <Entry
          key={skill.name}
          {...skill}
          id={skill.name}
          status={
            skill.name === productSkillName
              ? "只读"
              : items.some((t) => t.name === skill.name && t.enabled)
                ? "同名用户技能优先"
                : "办公技能"
          }
        />
      ))}
      <div className="pt-4 text-xs text-muted-foreground">
        用户技能 · {items.length} 项
      </div>
      {items.map((skill) => (
        <Entry
          key={skill.name}
          title={skill.name}
          description={skill.description}
          status={skill.enabled ? "已启用" : "已停用"}
        />
      ))}
    </>
  );
}

function McpList({ config }: { config: NonNullable<McpCatalog["items"]> }) {
  const servers = searchMcpServers(config, "");
  if (!servers.length)
    return <p>尚未配置服务。可在「更多 → 插件 → MCP」添加。</p>;
  return (
    <>
      <p className="text-xs text-muted-foreground">
        这里仅显示已保存的授权。实际可用工具以对话时的服务响应和权限筛选为准。
      </p>
      {servers.map(({ name, server, protocol, allowed }) => {
        const savedOnly = protocol !== "HTTP";
        const status = savedOnly
          ? "仅保存配置"
          : !isActiveMcpServer(server)
            ? "已停用"
            : "已启用";
        return (
          <Entry
            key={name}
            title={server.displayName || name}
            id={name}
            status={`${protocol} · ${status}`}
            description={
              savedOnly
                ? "当前聊天不连接此协议。"
                : allowed.length
                  ? `已授权 · ${[...new Set(allowed)].join("、")}`
                  : "未授权工具，不接入对话。"
            }
          />
        );
      })}
    </>
  );
}

const extensionStages = {
  compact_context: "context",
  watchdog: "tools",
  tool_summary: "result",
  generate_title: "answer",
} satisfies Record<
  NonNullable<AiChatTool["extension"]>["name"],
  LoopPoint["stage"]
>;

function ChatExtensions({
  items,
  stage,
}: {
  items: AiChatTool[];
  stage: LoopPoint["stage"];
}) {
  return (
    <>
      {items
        .filter(
          (t) => t.extension && extensionStages[t.extension.name] === stage,
        )
        .map((t) => (
          <Entry
            key={t.name}
            title={t.label}
            id={t.name}
            description={t.description}
            status={t.mode === "off" ? "已关闭" : "系统扩展 · 自动"}
          />
        ))}
      {stage === "context" && (
        <Entry {...mascotExtensions.memory} status="用户扩展 · 多云" />
      )}
    </>
  );
}

function OutsideExtensions() {
  return (
    <>
      <Entry {...mascotExtensions.care} status="用户扩展 · 问候与搭话" />
      {diaryExtensions.map((t) => (
        <Entry
          key={t.field}
          title={t.label}
          description={t.description}
          status="系统扩展 · 记录来源"
        />
      ))}
      <Entry {...reminderExtension} status="用户扩展 · 定时检查" />
      <Entry {...adviceExtension} status="用户扩展 · 戒烟页" />
    </>
  );
}
