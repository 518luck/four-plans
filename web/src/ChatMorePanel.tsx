import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Plug, Sparkles, UserRound, Wrench } from "lucide-react";
import AiChatRolesPanel from "./AiChatRolesPanel";
import AiChatSkillsPanel from "./AiChatSkillsPanel";
import AiChatToolsPanel from "./AiChatToolsPanel";
import McpConfigPanel from "./McpConfigPanel";
import type { MascotSettingsState } from "./useMascotSettings";

const tabs = [
  { id: "tools", name: "工具", icon: Wrench },
  { id: "mcp", name: "MCP", icon: Plug },
  { id: "skills", name: "技能", icon: Sparkles },
  { id: "roles", name: "角色", icon: UserRound },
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
      className="ai-chat-section-page ai-chat-more-page"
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
        <TabsList
          variant="line"
          className="ai-chat-more-tabs"
          aria-label="扩展配置"
        >
          {tabs.map(({ id, name, icon: Icon }) => (
            <TabsTrigger key={id} value={id}>
              <Icon aria-hidden="true" /> {name}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent value="tools" keepMounted>
          <AiChatToolsPanel
            visible={visible && tab === "tools"}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="mcp" keepMounted>
          <McpConfigPanel
            visible={visible && tab === "mcp"}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="skills" keepMounted>
          <AiChatSkillsPanel
            visible={visible && tab === "skills"}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="roles" keepMounted>
          <AiChatRolesPanel
            visible={visible && tab === "roles"}
            roles={config.roles}
            loadError={config.roleLoadError}
            onRetry={config.reload}
            onSave={config.saveRole}
            onToggle={config.setRoleEnabled}
            onUse={onUseRole}
            canStartChat={canStartChat}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
      </Tabs>
    </section>
  );
}
