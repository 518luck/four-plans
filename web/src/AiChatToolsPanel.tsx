import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  CalendarCheck,
  CigaretteOff,
  TextCursorInput,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import type { AiChatToolPatch, ChatModelBinding } from "../../shared/contracts";
import { getChatModels } from "./aiChatModels";
import { ApiError, listChatTools, updateChatTool } from "./api";
import { matchesCatalog } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import SelectField from "./SelectField";
import { useChatCatalog } from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

const toolIcons: Record<string, LucideIcon> = {
  read_plans: CalendarCheck,
  read_quit_summary: CigaretteOff,
  generate_title: TextCursorInput,
};

function TitleModelSelect({
  config,
  binding,
  disabled,
  onChange,
}: {
  config: MascotSettingsState;
  binding?: ChatModelBinding;
  disabled: boolean;
  onChange: (binding: ChatModelBinding) => void;
}) {
  const id = useId();
  const { groups, selected } = getChatModels(
    config.available,
    config.settings,
    binding ?? null,
  );
  const items = [
    {
      value: "",
      label: "跟随聊天模型",
      binding: { providerId: "", model: "" },
    },
    ...groups.flatMap((provider) =>
      provider.models.map((model) => ({
        value: provider.id + ":" + model.id,
        label: provider.name + " · " + model.label,
        binding: { providerId: provider.id, model: model.id },
      })),
    ),
  ];
  const value = binding ? binding.providerId + ":" + binding.model : "";
  const unavailable = binding && !selected;
  return (
    <>
      <Label htmlFor={id} className="shrink-0">
        标题模型
      </Label>
      <SelectField
        id={id}
        size="sm"
        className="max-w-[75%]"
        disabled={disabled || (!binding && !groups.length)}
        value={value}
        items={
          unavailable
            ? [
                ...items,
                { value, label: binding.model + "（不可用）", disabled: true },
              ]
            : items
        }
        onValueChange={(next) => {
          const item = items.find(({ value }) => value === next);
          if (item) onChange(item.binding);
        }}
      />
    </>
  );
}

export default function AiChatToolsPanel({
  visible,
  search,
  config,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  config: MascotSettingsState;
  onUnauthorized: () => void;
}) {
  const headingId = useId();
  const {
    items: tools,
    setItems,
    loadError,
    retry,
  } = useChatCatalog(visible, listChatTools, onUnauthorized);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const matches = tools?.filter(({ name, label, description }) =>
    matchesCatalog(search, name, label, description),
  );

  async function save(patch: AiChatToolPatch) {
    setSaving(true);
    setError("");
    try {
      setItems(await updateChatTool(patch));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>内置工具</h1>
        <p>普通聊天和多云按需查询记录。修改自动保存，从下一条消息起生效。</p>
        {saving && (
          <span role="status" className="ai-chat-catalog-message">
            正在保存…
          </span>
        )}
      </header>
      {(loadError || error) && (
        <Alert variant="destructive">
          <AlertDescription>
            {loadError || error}
            {loadError && (
              <Button type="button" variant="outline" size="sm" onClick={retry}>
                重试
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {!tools && !loadError && (
        <p className="ai-chat-catalog-message" role="status">
          正在加载工具…
        </p>
      )}
      {matches?.length ? (
        <ul className="ai-chat-catalog" aria-label="内置工具列表">
          {matches.map(({ name, label, description, mode, binding }) => {
            const Icon = toolIcons[name] ?? Wrench;
            const enabledMode =
              name === "generate_title" ? "auto" : "on_demand";
            return (
              <ChatCatalogCard
                key={name}
                icon={<Icon size={19} aria-hidden="true" />}
                title={
                  <>
                    <h2>{label}</h2>
                    <code>{name}</code>
                  </>
                }
                toggle={
                  <Switch
                    aria-label={label}
                    aria-describedby={`${headingId}-${name}`}
                    checked={mode !== "off"}
                    disabled={saving}
                    onCheckedChange={(checked) =>
                      void save({ name, mode: checked ? enabledMode : "off" })
                    }
                  />
                }
                footer={
                  name === "generate_title" && (
                    <TitleModelSelect
                      config={config}
                      binding={binding}
                      disabled={saving || mode === "off"}
                      onChange={(next) => void save({ name, ...next })}
                    />
                  )
                }
              >
                <p id={`${headingId}-${name}`}>{description}</p>
              </ChatCatalogCard>
            );
          })}
        </ul>
      ) : (
        matches && <ChatCatalogNoResults />
      )}
    </section>
  );
}
