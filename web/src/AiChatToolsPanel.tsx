import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import { Switch } from "@/components/ui/switch";
import {
  CalendarCheck,
  CigaretteOff,
  Files,
  FileSearch,
  BookOpen,
  TextCursorInput,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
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

const queryCondition =
  "开启后，普通聊天和多云会在需要时查询。普通聊天还需开启「结合我的计划与戒烟情况」。";

const toolDetails: Record<
  string,
  { Icon: LucideIcon; scope: string; condition: string; example: string }
> = {
  read_plans: {
    Icon: CalendarCheck,
    scope:
      "按看板顺序先列出今天计划，再列出三天计划，合计最多 6 条。每条包含任务标题、所属计划和完成状态。",
    condition: queryCondition,
    example: "今天还有哪些任务没完成？",
  },
  read_quit_summary: {
    Icon: CigaretteOff,
    scope:
      "根据本轮无烟时长和戒烟档案估算少抽的支数和节省的金额，并列出最常见的 3 个诱发场景及出现次数。",
    condition: queryCondition,
    example: "这轮戒烟我坚持了多久，省了多少钱？",
  },
  ls: {
    Icon: Files,
    scope:
      "当前会话的图片、文档、表格和文本文件，仅列出名称、标识和大小等信息。",
    condition: "会话有附件且需要查找文件时按需调用。",
    example: "这段对话里我发过哪些附件？",
  },
  grep: {
    Icon: FileSearch,
    scope: "搜索当前会话的文本、代码、文档文字和表格内容，不区分英文大小写。",
    condition: "需要定位关键词时调用，可根据返回的行号继续读取。",
    example: "帮我找到会议记录里提到预算的地方。",
  },
  read: {
    Icon: BookOpen,
    scope:
      "读取当前会话的图片、PDF 页面、文字或代码行，也可按工作表和单元格范围读取数据。",
    condition:
      "新图片直接随问题发送。查看历史图片或 PDF 页面需使用视觉模型，长文本按行读取。",
    example: "请解释 PDF 第 2 页的图表。",
  },
  generate_title: {
    Icon: TextCursorInput,
    scope: "标题模型会收到首轮提问和最终回答，包括回答中引用的附件或个人记录内容。不额外发送附件、思考过程或工具结果。",
    condition:
      "开启后，新建普通聊天时会额外调用一次模型生成标题。继续聊天时不会改写标题。",
    example: "周末去杭州玩两天，怎么安排行程？",
  },
};

const modeLabels = { off: "已关闭", on_demand: "按需调用", auto: "自动调用" };

function ToolDetails({
  tool,
  children,
  onClose,
}: {
  tool: AiChatTool;
  children: ReactNode;
  onClose: () => void;
}) {
  const details = toolDetails[tool.name];
  return (
    <Modal title={tool.label} onClose={onClose}>
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <code className="text-xs text-muted-foreground">{tool.name}</code>
          <Badge variant="secondary">{modeLabels[tool.mode]}</Badge>
        </div>
        {details && (
          <dl className="flex flex-col gap-4 text-sm">
            <div className="grid gap-1">
              <dt className="font-medium">读取范围</dt>
              <dd className="leading-relaxed text-muted-foreground">
                {details.scope}
              </dd>
            </div>
            <div className="grid gap-1">
              <dt className="font-medium">调用条件</dt>
              <dd className="leading-relaxed text-muted-foreground">
                {details.condition}
              </dd>
            </div>
            <div className="grid gap-1">
              <dt className="font-medium">提问示例</dt>
              <dd className="leading-relaxed text-muted-foreground">
                {details.example}
              </dd>
            </div>
          </dl>
        )}
        {children}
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
    <Field>
      <FieldLabel htmlFor={id}>标题模型</FieldLabel>
      <SelectField
        id={id}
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
    </Field>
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
  const [detailName, setDetailName] = useState<string>();
  const [error, setError] = useState("");
  const detail = tools?.find(({ name }) => name === detailName);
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

  const savingMessage = saving && (
    <span role="status" className="ai-chat-catalog-message">
      正在保存…
    </span>
  );
  const errorMessage = (loadError || error) && (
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
  );

  return (
    <section aria-labelledby={headingId}>
      <header className="ai-chat-catalog-heading">
        <h1 id={headingId}>内置工具</h1>
        <p>
          普通聊天和多云按需查询记录与会话附件。修改自动保存，从下一条消息起生效。
        </p>
        {!detail && savingMessage}
      </header>
      {!detail && errorMessage}
      {!tools && !loadError && (
        <p className="ai-chat-catalog-message" role="status">
          正在加载工具…
        </p>
      )}
      {matches?.length ? (
        <ul className="ai-chat-catalog" aria-label="内置工具列表">
          {matches.map((tool) => {
            const { name, label, description, mode } = tool;
            const Icon = toolDetails[name]?.Icon ?? Wrench;
            const enabledMode =
              name === "generate_title" ? "auto" : "on_demand";
            return (
              <ChatCatalogCard
                key={name}
                trigger={
                  <Button
                    type="button"
                    variant="link"
                    className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
                    aria-label={`工具详情：${label}`}
                    aria-haspopup="dialog"
                    disabled={saving}
                    onClick={() => {
                      setError("");
                      setDetailName(name);
                    }}
                  />
                }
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
        <ToolDetails tool={detail} onClose={() => setDetailName(undefined)}>
          {detail.name === "generate_title" && (
            <TitleModelSelect
              config={config}
              binding={detail.binding}
              disabled={saving || detail.mode === "off"}
              onChange={(next) =>
                void save({ name: "generate_title", ...next })
              }
            />
          )}
          {savingMessage}
          {errorMessage}
        </ToolDetails>
      )}
    </section>
  );
}
