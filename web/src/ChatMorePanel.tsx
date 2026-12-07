import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  return (
    <section
      className="ai-chat-section-page"
      hidden={!visible}
      aria-label="更多"
    >
      <h1>更多</h1>
      <Tabs
        value={tab}
        onValueChange={(next) => {
          const selected = tabs.find(({ id }) => id === next);
          if (selected) onTabChange(selected.id);
        }}
      >
        <TabsList className="ai-chat-more-tabs" aria-label="扩展配置">
          {tabs.map(({ id, name, icon: Icon }) => (
            <TabsTrigger key={id} value={id}>
              <Icon /> {name}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="mcp" keepMounted>
          <McpConfigPanel
            visible={visible && tab === "mcp"}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="skills" keepMounted>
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
        </TabsContent>
      </Tabs>
    </section>
  );
}
