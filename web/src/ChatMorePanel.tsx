import WorkspaceContent from "./WorkspaceContent";
import { Button } from "@/components/ui/button";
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
import {
  ChevronDown,
  Clock3,
  Plug,
  Puzzle,
  Radar,
  Search,
  SlidersHorizontal,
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
import AiChatRolesPanel from "./AiChatRolesPanel";
import AiChatSkillsPanel from "./AiChatSkillsPanel";
import AiChatToolsPanel, { useToolCatalog } from "./AiChatToolsPanel";
import MascotPersonalitiesPanel from "./MascotPersonalitiesPanel";
import McpConfigPanel from "./McpConfigPanel";
import ScheduledTasksPanel, {
  type ScheduleNavigation,
} from "./ScheduledTasksPanel";
import type { MascotSettingsState } from "./useMascotSettings";

const automationTabs = [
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

const groups = [
  {
    id: "system",
    label: "系统操作",
    icon: SlidersHorizontal,
    tabs: systemTabs,
  },
  {
    id: "automation",
    label: "扩展与自动化",
    icon: Puzzle,
    tabs: automationTabs,
  },
] as const;

type Group = (typeof groups)[number];
export type ChatMoreTab = Group["tabs"][number]["id"];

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
  const [group, setGroup] = useState<Group>(groups[0]);
  const [selections, setSelections] = useState<
    Record<Group["id"], ChatMoreTab>
  >({
    system: "tools",
    automation: "mcp",
  });
  const tab = selections[group.id];

  function selectTab(id: ChatMoreTab) {
    const target = groups.find((entry) =>
      entry.tabs.some((item) => item.id === id),
    )!;
    setGroup(target);
    setSelections((prev) => ({ ...prev, [target.id]: id }));
  }

  useImperativeHandle(ref, () => selectTab, []);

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
        : `搜索${group.tabs.find(({ id }) => id === tab)?.name}`;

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
      <WorkspaceContent>
        <Tabs
          className="ai-chat-more-panels"
          value={tab}
          onValueChange={(next) => {
            const selected = group.tabs.find(({ id }) => id === next);
            if (selected) selectTab(selected.id);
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
                      const selected = groups.find(({ id }) => id === next);
                      if (selected) setGroup(selected);
                    }}
                  >
                    {groups.map(({ id, label, icon: Icon }) => (
                      <DropdownMenuRadioItem key={id} value={id} closeOnClick>
                        <Icon aria-hidden="true" />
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
              searchField}
          </div>
          {toolPanel("tools")}
          {toolPanel("care")}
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
    </section>
  );
}
