import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import {
  Clock3,
  Plug,
  Puzzle,
  Radar,
  Search,
  Settings,
  Smile,
  Sparkles,
  UserRound,
  Wrench,
  X,
} from "lucide-react";
import {
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
  type Ref,
} from "react";
import SelectField from "./SelectField";
import AiChatRolesPanel from "./AiChatRolesPanel";
import AiChatSkillsPanel from "./AiChatSkillsPanel";
import AiChatToolsPanel, { useToolCatalog } from "./AiChatToolsPanel";
import MascotPersonalitiesPanel from "./MascotPersonalitiesPanel";
import McpConfigPanel from "./McpConfigPanel";
import ScheduledTasksPanel, {
  type ScheduleNavigation,
} from "./ScheduledTasksPanel";
import type { MascotSettingsState } from "./useMascotSettings";

const tabs = [
  { id: "mcp", name: "MCP", icon: Plug },
  { id: "skills", name: "技能", icon: Sparkles },
  { id: "extensions", name: "扩展", icon: Puzzle },
  { id: "schedule", name: "定时任务", icon: Clock3 },
] as const;

const systemTabs = [
  { id: "tools", name: "工具", icon: Wrench },
  { id: "care", name: "主动感知", icon: Radar },
  { id: "roles", name: "角色", icon: UserRound },
  { id: "personalities", name: "性格", icon: Smile },
] as const;

const systemOptions = systemTabs.map(({ id, name, icon }) => ({
  value: id,
  label: name,
  Icon: icon,
}));

type SystemTab = (typeof systemTabs)[number]["id"];
export type ChatMoreTab = (typeof tabs)[number]["id"] | SystemTab;

export default function ChatMorePanel({
  visible,
  ref,
  onMascotRolesVisible,
  config,
  mascotName,
  schedule,
  selectedRoleId,
  onUnauthorized,
}: {
  visible: boolean;
  ref: Ref<(tab: ChatMoreTab) => void>;
  onMascotRolesVisible?: (visible: boolean) => void;
  config: MascotSettingsState;
  mascotName: string;
  schedule: ScheduleNavigation;
  selectedRoleId?: string;
  onUnauthorized: () => void;
}) {
  const [tab, setTab] = useState<ChatMoreTab>("tools");
  useImperativeHandle(ref, () => setTab, []);

  const rolesVisible = visible && tab === "roles";
  useEffect(() => {
    if (!rolesVisible || !onMascotRolesVisible) return;
    onMascotRolesVisible(true);
    return () => onMascotRolesVisible(false);
  }, [rolesVisible, onMascotRolesVisible]);

  const catalog = useToolCatalog(
    visible && ["tools", "care", "extensions"].includes(tab),
    onUnauthorized,
  );
  const systemTab = systemTabs.find(({ id }) => id === tab);
  const [lastSystemTab, setLastSystemTab] = useState<SystemTab>("tools");
  const [marketOpen, setMarketOpen] = useState(false);
  const searchInput = useRef<HTMLInputElement>(null);
  const [searches, setSearches] = useState({
    tools: "",
    care: "",
    mcp: "",
    skills: "",
    extensions: "",
    roles: "",
    schedule: "",
    personalities: "",
  });
  const searchLabel =
    tab === "mcp"
      ? "搜索 MCP 服务或工具"
      : tab === "skills"
        ? "搜索已添加的技能"
        : `搜索${systemTab?.name ?? tabs.find(({ id }) => id === tab)?.name}`;

  function setSearch(value: string) {
    setSearches((current) => ({ ...current, [tab]: value }));
  }

  const searchField = (
    <InputGroup className="ai-chat-catalog-search">
      <InputGroupInput
        ref={searchInput}
        type="search"
        aria-label={searchLabel}
        placeholder={`${searchLabel}…`}
        value={searches[tab]}
        onChange={(event) => setSearch(event.target.value)}
      />
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
      {searches[tab] && (
        <InputGroupAddon align="inline-end">
          <InputGroupButton
            size="icon-xs"
            aria-label="清空搜索"
            title="清空搜索"
            onClick={() => {
              setSearch("");
              searchInput.current?.focus();
            }}
          >
            <X aria-hidden="true" />
          </InputGroupButton>
        </InputGroupAddon>
      )}
    </InputGroup>
  );

  function toolPanel(section: "tools" | "care" | "extensions") {
    return (
      <TabsContent value={section} keepMounted>
        <AiChatToolsPanel
          section={section}
          catalog={catalog}
          visible={visible && tab === section}
          search={searches[section]}
          config={config}
        />
      </TabsContent>
    );
  }

  return (
    <section
      className="ai-chat-section-page ai-chat-more-page"
      data-tab={tab}
      hidden={!visible}
      aria-label="更多"
    >
      <Tabs
        value={systemTab ? "system" : tab}
        onValueChange={(next) => {
          if (next === "system") return setTab(lastSystemTab);
          if (systemTab) setLastSystemTab(systemTab.id);
          const selected = tabs.find(({ id }) => id === next);
          if (selected) setTab(selected.id);
        }}
      >
        <div className="ai-chat-catalog-bar">
          <TabsList
            variant="line"
            className="ai-chat-more-tabs relative"
            aria-label="扩展配置"
          >
            <BaseTabs.Indicator className="ai-chat-more-indicator pointer-events-none absolute" />
            {tabs.map(({ id, name, icon: Icon }) => (
              <TabsTrigger key={id} value={id}>
                <Icon aria-hidden="true" /> {name}
              </TabsTrigger>
            ))}
            <TabsTrigger value="system">
              <Settings aria-hidden="true" /> 系统操作
            </TabsTrigger>
          </TabsList>
          {systemTab ? (
            <div className="ai-chat-system-controls">
              <SelectField
                className="ai-chat-system-select"
                aria-label="系统操作分类"
                items={systemOptions}
                value={systemTab.id}
                onValueChange={setTab}
              />
              {searchField}
            </div>
          ) : (
            tab !== "schedule" &&
            !(tab === "skills" && marketOpen) &&
            searchField
          )}
        </div>
        {toolPanel("extensions")}
        <TabsContent value="mcp" keepMounted>
          <McpConfigPanel
            visible={visible && tab === "mcp"}
            search={searches.mcp}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="skills" keepMounted>
          <AiChatSkillsPanel
            visible={visible && tab === "skills"}
            search={searches.skills}
            marketOpen={marketOpen}
            setMarketOpen={setMarketOpen}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="schedule" keepMounted>
          <ScheduledTasksPanel
            visible={visible && tab === "schedule"}
            search={searches.schedule}
            mascotName={mascotName}
            config={config}
            navigation={schedule}
            searchField={tab === "schedule" && searchField}
            clearSearch={() => setSearch("")}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent
          value="system"
          className="ai-chat-system-panel"
          keepMounted
        >
          <Tabs
            orientation="vertical"
            value={systemTab?.id ?? lastSystemTab}
            onValueChange={(next) => {
              const selected = systemTabs.find(({ id }) => id === next);
              if (selected) setTab(selected.id);
            }}
          >
            <div className="ai-chat-system-bar">
              <TabsList aria-label="系统操作分类" className="relative isolate">
                <BaseTabs.Indicator className="ai-chat-system-indicator pointer-events-none absolute -z-10" />
                {systemTabs.map(({ id, name, icon: Icon }) => (
                  <TabsTrigger key={id} value={id}>
                    <Icon aria-hidden="true" /> {name}
                  </TabsTrigger>
                ))}
              </TabsList>
            </div>
            {toolPanel("tools")}
            {toolPanel("care")}
            <TabsContent value="roles" keepMounted>
              <AiChatRolesPanel
                visible={rolesVisible}
                search={searches.roles}
                roles={config.roles}
                loadError={config.roleLoadError}
                onRetry={config.reload}
                onSave={config.saveRole}
                onToggle={config.setRoleEnabled}
                selectedRoleId={selectedRoleId}
                onUnauthorized={onUnauthorized}
              />
            </TabsContent>
            <TabsContent value="personalities">
              {visible && tab === "personalities" && (
                <MascotPersonalitiesPanel
                  search={searches.personalities}
                  config={config}
                />
              )}
            </TabsContent>
          </Tabs>
        </TabsContent>
      </Tabs>
    </section>
  );
}
