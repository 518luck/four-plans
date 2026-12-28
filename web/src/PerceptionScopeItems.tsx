import { useEffect, useRef, useState } from "react";
import { Clock3, Wrench } from "lucide-react";
import type { AiChatSkillSummary, AiChatTool } from "../../shared/contracts";
import {
  isActiveMcpServer,
  type McpConfig,
  type McpDiscovery,
} from "../../shared/mcpConfig.mts";
import { productSkillName } from "../../shared/systemSkills";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import {
  ToolDetails,
  PromptEditor,
  alwaysEnabled,
  extensionKinds,
  toolDetails,
  toolStatus,
} from "./AiChatToolsPanel";
import { ApiError, jsonBody, request, setAiChatSkillEnabled } from "./api";
import type { ActiveChatModel } from "./aiChatModels";
import { searchMcpServers, type McpCatalogEntry } from "./chatCatalog";
import { ChatCatalogCard } from "./ChatCatalogCard";
import FeishuReminderExtension, {
  type ReminderExtensionState,
} from "./FeishuReminderExtension";
import MascotExtensions, {
  DiaryExtensions,
  diaryExtensions,
} from "./MascotExtensions";
import McpServerCard from "./McpServerCard";
import McpServerEditor from "./McpServerEditor";
import { pendingMcpConnections } from "./mcpConnections";
import ModelSelectField from "./ModelSelectField";
import Modal from "./Modal";
import type { PerceptionOption } from "./perceptionCatalog";
import ProductManual from "./ProductManualReader";
import QuitAdviceExtension from "./QuitAdviceExtension";
import SkillEditor from "./SkillEditor";
import {
  BuiltinOfficeSkillCard,
  ProductSkillCard,
  UserSkillCard,
} from "./SkillCards";
import { builtinSkills, productTitle } from "./skillCatalog";
import type {
  McpCatalog,
  SkillCatalog,
  useToolCatalog,
} from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

export type PerceptionCapabilities = {
  skillCatalog: SkillCatalog;
  catalog: ReturnType<typeof useToolCatalog>;
  mcpCatalog: McpCatalog;
  config: MascotSettingsState;
  reminders: ReminderExtensionState;
  activeModel: ActiveChatModel;
  onOpenDefaults: () => void;
  onOpenDiary: () => void;
  onUnauthorized: () => void;
};

export default function PerceptionScopeItems({
  ids,
  options,
  label,
  capabilities,
}: {
  ids: string[];
  options: PerceptionOption[];
  label: string;
  capabilities: PerceptionCapabilities;
}) {
  const { skillCatalog, catalog, mcpCatalog, config } = capabilities;
  const [skillEditor, setSkillEditor] = useState<string | null>(null);
  const [manualOpen, setManualOpen] = useState(false);
  const [detailToolName, setDetailToolName] = useState<string | null>(null);
  const [mcpEditor, setMcpEditor] = useState<string | null>(null);
  const [mcpDiscovery, setMcpDiscovery] = useState<McpDiscovery>({});
  const [mcpSaving, setMcpSaving] = useState(false);
  const [mcpError, setMcpError] = useState("");
  const [mcpReload, setMcpReload] = useState(0);
  const [skillSaving, setSkillSaving] = useState<string | null>(null);
  const [skillError, setSkillError] = useState("");
  const onUnauthorized = useRef(capabilities.onUnauthorized);
  onUnauthorized.current = capabilities.onUnauthorized;

  const mcpKey = ids
    .filter((id) => id.startsWith("mcp:"))
    .map((id) => id.slice(4))
    .join("\n");
  const mcpConfig = mcpCatalog.items;

  useEffect(() => {
    if (!mcpConfig || !mcpKey) return;
    const names = mcpKey.split("\n");
    const servers = Object.fromEntries(
      Object.entries(mcpConfig.mcpServers).filter(([name]) =>
        names.includes(name),
      ),
    );
    const pending = pendingMcpConnections(
      { ...mcpConfig, mcpServers: servers },
      mcpDiscovery,
    );
    if (!pending) return;
    const controller = new AbortController();
    void request<McpDiscovery>("/api/settings/mcp/discover", {
      method: "POST",
      body: jsonBody(pending),
      signal: controller.signal,
    })
      .then((result) => {
        if (!controller.signal.aborted)
          setMcpDiscovery((current) => ({ ...current, ...result }));
      })
      .catch((cause: Error) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) {
          onUnauthorized.current();
          return;
        }
        const failed = Object.fromEntries(
          Object.keys(pending.mcpServers).map((name) => [
            name,
            { tools: [], error: cause.message },
          ]),
        );
        setMcpDiscovery((current) => ({ ...current, ...failed }));
      });
    return () => controller.abort();
  }, [mcpConfig, mcpKey, mcpDiscovery]);

  function refreshMcp(name: string) {
    setMcpDiscovery((current) => {
      const next = { ...current };
      delete next[name];
      return next;
    });
  }

  async function saveMcp(next: McpConfig, changedName?: string) {
    if (mcpSaving) return;
    setMcpSaving(true);
    setMcpError("");
    try {
      const saved = await request<McpConfig>("/api/settings/mcp", {
        method: "PUT",
        body: jsonBody(next),
      });
      mcpCatalog.setItems(saved);
      if (!mcpEditor) setMcpDiscovery({});
      else if (changedName) refreshMcp(changedName);
      if (changedName && isActiveMcpServer(saved.mcpServers[changedName]))
        setMcpReload((value) => value + 1);
      else setMcpEditor(null);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401)
        capabilities.onUnauthorized();
      else setMcpError((cause as Error).message);
    } finally {
      setMcpSaving(false);
    }
  }

  function toggleMcp(name: string, enabled: boolean) {
    const server = mcpConfig?.mcpServers[name];
    if (!mcpConfig || !server || !("url" in server)) return;
    void saveMcp({
      ...mcpConfig,
      mcpServers: { ...mcpConfig.mcpServers, [name]: { ...server, enabled } },
    });
  }

  function applySkill(saved: AiChatSkillSummary, originalName: string) {
    skillCatalog.setItems((current) => {
      const skills =
        originalName !== saved.name
          ? current?.filter(({ name }) => name !== originalName)
          : current;
      if (skills?.some(({ name }) => name === saved.name))
        return skills.map((skill) =>
          skill.name === saved.name ? saved : skill,
        );
      return [...(skills ?? []), saved].sort((left, right) =>
        left.name.localeCompare(right.name),
      );
    });
  }

  async function toggleSkill(name: string, enabled: boolean) {
    if (skillSaving) return;
    setSkillSaving(name);
    setSkillError("");
    try {
      const saved = await setAiChatSkillEnabled(name, enabled);
      skillCatalog.setItems((current) =>
        current
          ? current.map((skill) => (skill.name === saved.name ? saved : skill))
          : current,
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401)
        capabilities.onUnauthorized();
      else setSkillError((cause as Error).message);
    } finally {
      setSkillSaving(null);
    }
  }

  function mcpEntry(name: string): McpCatalogEntry | undefined {
    if (!mcpConfig) return undefined;
    return searchMcpServers(mcpConfig, "", mcpDiscovery).find(
      (entry) => entry.name === name,
    );
  }

  function toggleForTool(tool: AiChatTool) {
    if (alwaysEnabled(tool.name))
      return <Badge variant="secondary">始终启用</Badge>;
    const enabledMode = tool.extension ? "auto" : "on_demand";
    return (
      <Switch
        aria-label={tool.label}
        checked={tool.mode !== "off"}
        disabled={catalog.saving}
        onCheckedChange={(checked) =>
          void catalog.save({
            name: tool.name,
            mode: checked ? enabledMode : "off",
          })
        }
      />
    );
  }

  function renderMissing(id: string) {
    const name = id.slice(id.indexOf(":") + 1);
    return (
      <li key={id} className="perception-missing-card">
        <span className="perception-note">已移除 · {name}</span>
      </li>
    );
  }

  function renderItem(id: string) {
    const separator = id.indexOf(":");
    const type = separator < 0 ? id : id.slice(0, separator);
    const name = separator < 0 ? "" : id.slice(separator + 1);

    if (type === "skill") {
      const skill = skillCatalog.items?.find((item) => item.name === name);
      if (!skill) return renderMissing(id);
      return (
        <UserSkillCard
          key={id}
          skill={skill}
          saving={skillSaving === name}
          onEdit={() => setSkillEditor(name)}
          onToggle={(enabled) => void toggleSkill(name, enabled)}
        />
      );
    }

    if (type === "builtin") {
      const builtin = builtinSkills.find((item) => item.name === name);
      if (!builtin) return renderMissing(id);
      if (name === productSkillName) {
        return <ProductSkillCard key={id} onOpen={() => setManualOpen(true)} />;
      }
      return (
        <BuiltinOfficeSkillCard
          key={id}
          name={builtin.name}
          title={builtin.title}
          description={builtin.description}
          shadowed={skillCatalog.items?.some(
            (skill) => skill.enabled && skill.name === name,
          )}
        />
      );
    }

    if (type === "tool" || type === "extension") {
      const tool = catalog.items?.find(
        (item) =>
          item.name === name &&
          (type === "extension" ? Boolean(item.extension) : !item.extension),
      );
      if (tool) return renderTool(id, tool);
      if (type === "extension") {
        const extension = renderUserExtension(id, name);
        if (extension) return extension;
      }
      return renderMissing(id);
    }

    if (type === "mcp") {
      const entry = mcpEntry(name);
      if (!entry) return renderMissing(id);
      return (
        <McpServerCard
          key={id}
          entry={entry}
          saving={mcpSaving}
          onOpen={() => setMcpEditor(name)}
          onToggle={(enabled) => toggleMcp(name, enabled)}
        />
      );
    }

    if (type === "context") {
      const option = options.find((item) => item.id === id);
      return (
        <ChatCatalogCard
          key={id}
          kind="Context"
          icon={<Clock3 size={19} aria-hidden="true" />}
          title={<h3>{option?.title ?? "运行时上下文"}</h3>}
        >
          <p>{option?.description ?? "提问时所在的页面和北京时间。"}</p>
        </ChatCatalogCard>
      );
    }

    return renderMissing(id);
  }

  function renderTool(id: string, tool: AiChatTool) {
    const Icon = toolDetails[tool.name]?.Icon ?? Wrench;
    const note = toolStatus(tool, catalog.items);
    const category = tool.extension ? "扩展" : "工具";
    const kind = tool.extension ? extensionKinds[tool.extension.name] : "Tool";
    return (
      <ChatCatalogCard
        key={id}
        kind={kind}
        icon={<Icon size={19} aria-hidden="true" />}
        title={<h3>{tool.label}</h3>}
        trigger={
          <Button
            type="button"
            variant="link"
            className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
            aria-label={`${category}详情：${tool.label}`}
            aria-haspopup="dialog"
            disabled={catalog.saving}
            onClick={() => setDetailToolName(tool.name)}
          />
        }
        toggle={toggleForTool(tool)}
      >
        <p>{toolDetails[tool.name]?.summary ?? tool.description}</p>
        {tool.extension?.name === "compact_context" && (
          <p className="mt-2 break-all">
            {config.settings?.featureModels?.compaction
              ? config.settings.featureModels.compaction.providerId +
                " · " +
                config.settings.featureModels.compaction.model
              : config.settings?.providerId
                ? "跟随默认"
                : "跟随聊天模型"}{" "}
            · 系统管理
          </p>
        )}
        {tool.extension?.name === "generate_title" && (
          <p className="mt-2 break-all">
            {tool.binding
              ? tool.binding.providerId + " · " + tool.binding.model
              : config.settings?.providerId
                ? "跟随默认"
                : "跟随聊天模型"}{" "}
            ·{" "}
            {tool.extension.prompt === tool.extension.defaultPrompt
              ? "默认提示词"
              : "自定义提示词"}
          </p>
        )}
        {note && <p>{note}</p>}
      </ChatCatalogCard>
    );
  }

  function renderUserExtension(id: string, name: string) {
    if (name === "feishu_reminder")
      return (
        <FeishuReminderExtension
          key={id}
          {...capabilities.reminders}
          onUnauthorized={capabilities.onUnauthorized}
        />
      );
    if (name === "quit_advice")
      return (
        <QuitAdviceExtension
          key={id}
          config={config}
          onOpenDefaults={capabilities.onOpenDefaults}
          onUnauthorized={capabilities.onUnauthorized}
        />
      );
    if (name === "memory" || name === "care")
      return (
        <MascotExtensions
          key={id}
          config={config}
          matches={{ memory: name === "memory", care: name === "care" }}
          onOpenDiary={capabilities.onOpenDiary}
        />
      );
    const diary = diaryExtensions.filter((entry) => entry.field === name);
    if (diary.length)
      return <DiaryExtensions key={id} config={config} entries={diary} />;
    return null;
  }

  const detailTool = catalog.items?.find(
    (tool) => tool.name === detailToolName,
  );
  const error = skillError || catalog.error || (mcpEditor ? "" : mcpError);
  return (
    <>
      {error && (
        <p role="alert" className="ai-chat-catalog-error">
          {error}
        </p>
      )}
      <ul
        className="ai-chat-catalog is-grid auto-rows-fr perception-cards"
        aria-label={label}
      >
        {ids.map(renderItem)}
      </ul>
      {skillEditor && (
        <SkillEditor
          name={skillEditor}
          onClose={() => setSkillEditor(null)}
          onUnauthorized={capabilities.onUnauthorized}
          onSaved={(saved) => {
            applySkill(saved, skillEditor);
            setSkillEditor(null);
          }}
        />
      )}
      {manualOpen && (
        <Modal
          title={productTitle}
          onClose={() => setManualOpen(false)}
          size="lg"
          fixedHeight
        >
          <div className="flex min-h-0 flex-col p-4 sm:p-6">
            <p className="text-sm text-muted-foreground">
              内置技能 · {productSkillName} · 只读
            </p>
            <ProductManual />
          </div>
        </Modal>
      )}
      {detailTool && (
        <ToolDetails
          activeModel={capabilities.activeModel}
          tool={detailTool}
          status={toolStatus(detailTool, catalog.items)}
          toggle={!detailTool.extension && toggleForTool(detailTool)}
          onClose={() => setDetailToolName(null)}
        >
          {detailTool.extension?.name === "generate_title" && (
            <FieldGroup className="flex-1">
              <ModelSelectField
                label="执行模型"
                inheritLabel={
                  config.settings?.providerId ? "跟随默认" : "跟随聊天模型"
                }
                providers={config.available}
                value={detailTool.binding}
                disabled={catalog.saving || detailTool.mode === "off"}
                onChange={(next) =>
                  void catalog.save({
                    name: "generate_title",
                    ...(next ?? { providerId: "", model: "" }),
                  })
                }
              />
              <PromptEditor
                key={detailTool.extension.prompt}
                extension={detailTool.extension}
                disabled={catalog.saving || detailTool.mode === "off"}
                save={catalog.save}
              />
            </FieldGroup>
          )}
          {catalog.saving && (
            <span role="status" className="ai-chat-catalog-message">
              正在保存…
            </span>
          )}
          {catalog.error && (
            <Alert variant="destructive">
              <AlertDescription>{catalog.error}</AlertDescription>
            </Alert>
          )}
        </ToolDetails>
      )}
      {mcpConfig && mcpEditor && (
        <McpServerEditor
          key={mcpReload}
          config={mcpConfig}
          entry={mcpEntry(mcpEditor)}
          initialSearch=""
          saving={mcpSaving}
          saveError={mcpError}
          onClose={() => {
            if (mcpSaving) return;
            setMcpError("");
            setMcpEditor(null);
          }}
          onRefresh={refreshMcp}
          onSave={(next, changedName) => void saveMcp(next, changedName)}
        />
      )}
    </>
  );
}
