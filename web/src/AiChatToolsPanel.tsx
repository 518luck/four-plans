import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  CalendarCheck,
  ChevronRight,
  CigaretteOff,
  TextCursorInput,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useId, useState } from "react";
import type {
  AiChatTool,
  AiChatToolPatch,
  ChatModelBinding,
} from "../../shared/contracts";
import { getChatModels } from "./aiChatModels";
import { ApiError, listChatTools, updateChatTool } from "./api";
import { matchesCatalog } from "./chatCatalog";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import Modal from "./Modal";
import SelectField from "./SelectField";
import { useChatCatalog } from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

const recordTools: Record<
  string,
  { Icon: LucideIcon; scope: string; example: string }
> = {
  read_plans: {
    Icon: CalendarCheck,
    scope:
      "按看板顺序先列出今天计划，再列出三天计划，合计最多 6 条。每条包含任务标题、所属计划和完成状态。",
    example: "今天还有哪些任务没完成？",
  },
  read_quit_summary: {
    Icon: CigaretteOff,
    scope:
      "根据本轮无烟时长和戒烟档案估算少抽的支数和节省的金额，并列出最常见的 3 个诱发场景及出现次数。",
    example: "这轮戒烟我坚持了多久，省了多少钱？",
  },
};

function ToolDetails({
  tool,
  onClose,
}: {
  tool: AiChatTool;
  onClose: () => void;
}) {
  const { scope, example } = recordTools[tool.name];
  return (
    <Modal title={tool.label} onClose={onClose}>
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <code className="text-xs text-muted-foreground">{tool.name}</code>
          <Badge variant="secondary">
            {tool.mode === "off" ? "已关闭" : "按需调用"}
          </Badge>
        </div>
        <dl className="flex flex-col gap-4 text-sm">
          <div className="grid gap-1">
            <dt className="font-medium">读取范围</dt>
            <dd className="leading-relaxed text-muted-foreground">{scope}</dd>
          </div>
          <div className="grid gap-1">
            <dt className="font-medium">调用条件</dt>
            <dd className="leading-relaxed text-muted-foreground">
              开启后，普通聊天和多云会在需要时查询。普通聊天还需开启「结合我的计划与戒烟情况」。
            </dd>
          </div>
          <div className="grid gap-1">
            <dt className="font-medium">提问示例</dt>
            <dd className="leading-relaxed text-muted-foreground">{example}</dd>
          </div>
        </dl>
      </div>
    </Modal>
  );
}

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
  const [detail, setDetail] = useState<AiChatTool>();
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
          {matches.map((tool) => {
            const { name, label, description, mode, binding } = tool;
            const record = recordTools[name];
            const Icon =
              record?.Icon ??
              (name === "generate_title" ? TextCursorInput : Wrench);
            const enabledMode =
              name === "generate_title" ? "auto" : "on_demand";
            return (
              <ChatCatalogCard
                key={name}
                trigger={
                  record && (
                    <Button
                      type="button"
                      variant="link"
                      className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
                      aria-label={`工具详情：${label}`}
                      aria-haspopup="dialog"
                      disabled={saving}
                      onClick={() => setDetail(tool)}
                    />
                  )
                }
                icon={<Icon size={19} aria-hidden="true" />}
                title={
                  <>
                    <h2>
                      {label}
                      {record && <ChevronRight size={14} aria-hidden="true" />}
                    </h2>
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
      {visible && detail && (
        <ToolDetails tool={detail} onClose={() => setDetail(undefined)} />
      )}
    </section>
  );
}
