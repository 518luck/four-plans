import type { PerceptionScope } from "../../shared/perception";
import WorkspaceContent from "./WorkspaceContent";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import { useWorkspaceResource } from "./workspaceRefresh";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Tabs as BaseTabs } from "@base-ui/react/tabs";
import { ChevronDown, Search, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import AgentLoopPanel from "./AgentLoopPanel";
import AgentLoopCatalog from "./AgentLoopCatalog";
import type { LoopPoint } from "./agentLoopPositions";
import AiChatRolesPanel from "./AiChatRolesPanel";
import AiChatSkillsPanel from "./AiChatSkillsPanel";
import type { ActiveChatModel } from "./aiChatModels";
import AiChatToolsPanel from "./AiChatToolsPanel";
import RuntimePluginsPanel, {
  RuntimePluginFilters,
  type RuntimePluginFilter,
} from "./RuntimePluginsPanel";
import {
  moreGroupFor,
  moreGroups,
  type ChatMoreTab,
  type MoreGroup,
} from "./chatMoreTabs";
import {
  useChatCatalog,
  useRuntimePluginsCatalog,
  useToolCatalog,
} from "./useChatCatalog";
import { listAiChatSkills, type ReminderSettings } from "./api";
import MascotContextPanel from "./MascotContextPanel";
import MascotPersonalitiesPanel from "./MascotPersonalitiesPanel";
import McpConfigPanel, { loadMcpConfig } from "./McpConfigPanel";
import ScheduledTasksPanel, {
  type ScheduleNavigation,
} from "./ScheduledTasksPanel";
import type { ReminderExtensionState } from "./FeishuReminderExtension";
import type { MascotSettingsState } from "./useMascotSettings";

export default function ChatMorePanel({
  activeModel,
  visible,
  tab,
  onTabChange,
  editingScope,
  onEditingScopeChange,
  config,
  mascotName,
  schedule,
  selectedRoleId,
  onUnauthorized,
}: {
  activeModel: ActiveChatModel;
  visible: boolean;
  tab: ChatMoreTab;
  onTabChange: (tab: ChatMoreTab) => void;
  editingScope: PerceptionScope | null;
  onEditingScopeChange: (scope: PerceptionScope | null) => void;
  config: MascotSettingsState;
  mascotName: string;
  schedule: ScheduleNavigation;
  selectedRoleId?: string;
  onUnauthorized: () => void;
}) {
  const group = moreGroupFor(tab);
  const lastTab = useRef<Record<MoreGroup["id"], ChatMoreTab>>({
    plugins: "mcp",
    capabilities: "tools",
  });
  useEffect(() => {
    lastTab.current[group.id] = tab;
  }, [group, tab]);

  const rolesVisible = visible && tab === "roles";
  const reminder = useWorkspaceResource<ReminderSettings>(
    visible && (tab === "extensions" || tab === "context"),
    "/api/settings/reminder",
    onUnauthorized,
  );
  const reminders: ReminderExtensionState = {
    settings: reminder.data,
    loading: reminder.loading,
    onRetry: reminder.retry,
    onSaved(settings) {
      reminder.saved(settings);
      toast.add({ title: "飞书提醒设置已保存", type: "success" });
    },
  };
  const [loopPoint, setLoopPoint] = useState<LoopPoint | null>(null);
  const point = visible && tab === "agent-loop" ? loopPoint : null;

  const mcpCatalog = useChatCatalog(
    visible &&
      (tab === "context" || tab === "mcp" || point?.category === "mcp"),
    loadMcpConfig,
    onUnauthorized,
  );
  const skillCatalog = useChatCatalog(
    visible &&
      (tab === "context" || tab === "skills" || point?.category === "skill"),
    listAiChatSkills,
    onUnauthorized,
  );
  const catalog = useToolCatalog(
    visible &&
      (["tools", "context", "extensions"].includes(tab) ||
        point?.category === "tool" ||
        (point?.category === "extension" && point.stage !== "outside")),
    onUnauthorized,
  );
  const runtimePluginsCatalog = useRuntimePluginsCatalog(
    visible && tab === "runtime-plugins",
    onUnauthorized,
  );
  const [marketOpen, setMarketOpen] = useState(false);
  const searchKey = tab === "context" && editingScope ? "contextDetail" : tab;
  const searchInput = useRef<HTMLInputElement>(null);
  const [searches, setSearches] = useState({
    tools: "",
    context: "",
    contextDetail: "",
    mcp: "",
    skills: "",
    extensions: "",
    "runtime-plugins": "",
    roles: "",
    schedule: "",
    personalities: "",
  });
  const [runtimePluginFilter, setRuntimePluginFilter] =
    useState<RuntimePluginFilter>("all");
  const searchLabel =
    searchKey === "contextDetail"
      ? "搜索可关联的能力"
      : tab === "mcp"
        ? "搜索 MCP 服务或工具"
        : `搜索${group.tabs.find(({ id }) => id === tab)?.name}`;

  function setSearch(value: string) {
    setSearches((current) => ({ ...current, [searchKey]: value }));
  }

  const searchField = searchKey !== "agent-loop" && (
    <InputGroup className="ai-chat-catalog-search">
      <InputGroupInput
        ref={searchInput}
        type="search"
        aria-label={searchLabel}
        placeholder={`${searchLabel}…`}
        value={searches[searchKey]}
        onChange={(event) => setSearch(event.target.value)}
      />
      <InputGroupAddon>
        <Search aria-hidden="true" />
      </InputGroupAddon>
      {searches[searchKey] && (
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
  const barTrailing =
    tab === "runtime-plugins" && searchField ? (
      <div className="ai-chat-catalog-controls">
        <RuntimePluginFilters
          plugins={runtimePluginsCatalog.items?.plugins ?? []}
          search={searches["runtime-plugins"]}
          value={runtimePluginFilter}
          onChange={setRuntimePluginFilter}
        />
        {searchField}
      </div>
    ) : (
      searchField
    );

  function toolPanel(section: "tools" | "extensions") {
    return (
      <TabsContent value={section} keepMounted>
        <AiChatToolsPanel
          activeModel={activeModel}
          section={section}
          reminders={reminders}
          catalog={catalog}
          visible={visible && tab === section}
          search={searches[section]}
          onOpenDefaults={schedule.onOpenProviders}
          onOpenDiary={schedule.onOpenDiary}
          onUnauthorized={onUnauthorized}
          config={config}
        />
      </TabsContent>
    );
  }

  return (
    <WorkspaceContent>
      <Tabs
        className="ai-chat-more-panels"
        value={tab}
        onValueChange={(next) => {
          const selected = group.tabs.find(({ id }) => id === next);
          if (selected) onTabChange(selected.id);
        }}
      >
        <div className="ai-chat-catalog-bar">
          <div className="ai-chat-more-navigation">
            <DropdownMenu>
              <DropdownMenuTrigger
                render={
                  <Button variant="ghost" className="ai-chat-more-picker" />
                }
              >
                {group.label}
                <ChevronDown aria-hidden="true" />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                className="ai-chat-more-groups"
                aria-label="切换功能分组"
                sideOffset={6}
              >
                <DropdownMenuRadioGroup
                  value={group.id}
                  onValueChange={(next) => {
                    const selected = moreGroups.find(({ id }) => id === next);
                    if (selected) onTabChange(lastTab.current[selected.id]);
                  }}
                >
                  {moreGroups.map(({ id, label }) => (
                    <DropdownMenuRadioItem key={id} value={id} closeOnClick>
                      {label}
                    </DropdownMenuRadioItem>
                  ))}
                </DropdownMenuRadioGroup>
              </DropdownMenuContent>
            </DropdownMenu>
            <TabsList
              variant="line"
              className="ai-chat-more-tabs relative"
              aria-label={group.label}
            >
              <span className="pointer-events-none absolute inset-0 overflow-clip">
                <BaseTabs.Indicator className="ai-chat-more-indicator absolute" />
              </span>
              {group.tabs.map(({ id, name, icon: Icon }) => (
                <TabsTrigger key={id} value={id}>
                  <Icon aria-hidden="true" /> {name}
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {tab !== "schedule" &&
            !(tab === "skills" && marketOpen) &&
            barTrailing}
        </div>
        {toolPanel("tools")}
        <TabsContent value="context" keepMounted>
          <MascotContextPanel
            visible={visible && tab === "context"}
            catalog={catalog}
            skillCatalog={skillCatalog}
            mcpCatalog={mcpCatalog}
            activeModel={activeModel}
            config={config}
            reminders={reminders}
            onOpenDefaults={schedule.onOpenProviders}
            onOpenDiary={schedule.onOpenDiary}
            search={searches.context}
            editing={editingScope}
            detailQuery={searches.contextDetail}
            onEdit={(scope) => {
              onEditingScopeChange(scope);
              setSearches((current) => ({ ...current, contextDetail: "" }));
            }}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="agent-loop">
          {visible && tab === "agent-loop" && (
            <AgentLoopPanel
              onInspect={setLoopPoint}
              onUnauthorized={onUnauthorized}
            />
          )}
          {point && (
            <AgentLoopCatalog
              point={point}
              onSelect={setLoopPoint}
              tools={catalog}
              skills={skillCatalog}
              mcp={mcpCatalog}
            />
          )}
        </TabsContent>
        <TabsContent value="runtime-plugins">
          <RuntimePluginsPanel
            visible={visible && tab === "runtime-plugins"}
            search={searches["runtime-plugins"]}
            filter={runtimePluginFilter}
            catalog={runtimePluginsCatalog}
          />
        </TabsContent>
        {toolPanel("extensions")}
        <TabsContent value="mcp" keepMounted>
          <McpConfigPanel
            mcpCatalog={mcpCatalog}
            visible={visible && tab === "mcp"}
            search={searches.mcp}
            onUnauthorized={onUnauthorized}
          />
        </TabsContent>
        <TabsContent value="skills" keepMounted>
          <AiChatSkillsPanel
            visible={visible && tab === "skills"}
            skillCatalog={skillCatalog}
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
    </WorkspaceContent>
  );
}
