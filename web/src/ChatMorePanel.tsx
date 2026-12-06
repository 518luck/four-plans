import { useId } from "react";
import { Plug, Sparkles } from "lucide-react";
import AiChatRolesPanel from "./AiChatRolesPanel";
import AiChatSkillsPanel from "./AiChatSkillsPanel";
import McpConfigPanel from "./McpConfigPanel";
import type { MascotSettingsState } from "./useMascotSettings";

const tabs = [
  { id: "mcp", name: "MCP 配置", icon: Plug },
  { id: "skills", name: "角色与技能", icon: Sparkles },
] as const;

export type ChatMoreTab = (typeof tabs)[number]["id"];

export default function ChatMorePanel({
  visible,
  tab,
  onTabChange,
  config,
  onUseRole,
  canStartChat,
  onUnauthorized,
}: {
  visible: boolean;
  tab: ChatMoreTab;
  onTabChange: (tab: ChatMoreTab) => void;
  config: MascotSettingsState;
  onUseRole: (id: string) => void;
  canStartChat: boolean;
  onUnauthorized: () => void;
}) {
  const id = useId();

  return (
    <section
      className="ai-chat-section-page"
      hidden={!visible}
      aria-labelledby={id}
    >
      <h1 id={id}>更多</h1>
      <div className="ai-chat-more-tabs" role="tablist" aria-label="扩展配置">
        {tabs.map(({ id: key, name, icon: Icon }, index) => (
          <button
            key={key}
            type="button"
            id={`${id}-tab-${key}`}
            role="tab"
            aria-selected={tab === key}
            aria-controls={`${id}-panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            onClick={() => onTabChange(key)}
            onKeyDown={(event) => {
              const nextIndex =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? tabs.length - 1
                    : event.key === "ArrowLeft"
                      ? (index + tabs.length - 1) % tabs.length
                      : event.key === "ArrowRight"
                        ? (index + 1) % tabs.length
                        : -1;
              if (nextIndex < 0) return;
              event.preventDefault();
              const next = tabs[nextIndex].id;
              onTabChange(next);
              document.getElementById(`${id}-tab-${next}`)?.focus();
            }}
          >
            <Icon size={15} aria-hidden="true" /> {name}
          </button>
        ))}
      </div>
      <div
        id={`${id}-panel-mcp`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-mcp`}
        hidden={tab !== "mcp"}
      >
        <McpConfigPanel
          visible={visible && tab === "mcp"}
          onUnauthorized={onUnauthorized}
        />
      </div>
      <div
        id={`${id}-panel-skills`}
        role="tabpanel"
        aria-labelledby={`${id}-tab-skills`}
        hidden={tab !== "skills"}
      >
        <div className="ai-chat-skill-catalogs">
          <AiChatRolesPanel
            visible={visible && tab === "skills"}
            roles={config.roles}
            loadError={config.roleLoadError}
            onRetry={config.reload}
            onSave={config.saveRole}
            onUse={onUseRole}
            canStartChat={canStartChat}
            onUnauthorized={onUnauthorized}
          />
          <AiChatSkillsPanel
            visible={visible && tab === "skills"}
            onUnauthorized={onUnauthorized}
          />
        </div>
      </div>
    </section>
  );
}
