import PageLoading from "./PageLoading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldDescription,
} from "@/components/ui/field";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  Table,
  TableHeader,
  TableHead,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import {
  CalendarCheck,
  CalendarPlus,
  ChevronDown,
  LayoutGrid,
  PanelsTopLeft,
  Paperclip,
  NotebookPen,
  History,
  CalendarClock,
  ShieldCheck,
  Moon,
  BatteryLow,
  HeartPulse,
  CloudRain,
  Hourglass,
  CalendarDays,
  ListChecks,
  Repeat2,
  Minimize2,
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
import { personalityTuning } from "../../shared/mascotPersonalities.mts";
import { useChatModels } from "./aiChatModels";
import { ApiError, listChatTools, updateChatTool } from "./api";
import { matchesCatalog } from "./chatCatalog";
import {
  ChatCatalogCard,
  ChatCatalogKind,
  ChatCatalogNoResults,
} from "./ChatCatalogCard";
import Modal from "./Modal";
import SelectField from "./SelectField";
import { useChatCatalog } from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

const queryCondition =
  "开启后，普通聊天和多云会在需要时查询。普通聊天还需开启「结合我的计划与戒烟情况」。";

const toolPages = {
  计划: CalendarCheck,
  戒烟: CigaretteOff,
  历史: History,
};

const toolDetails: Record<
  string,
  {
    Icon: LucideIcon;
    page?: keyof typeof toolPages;
    summary?: string;
    scope: string;
    condition: string;
    example: string;
  }
> = {
  read_plans: {
    page: "计划",
    summary: "查看今天和三天计划的任务进度",
    Icon: CalendarCheck,
    scope:
      "按看板顺序先列今天和三天计划，合计最多 6 条。关闭后，历史检索将排除计划，改期草案和计划类主动感知也会暂停。",
    condition: queryCondition,
    example: "今天还有哪些任务没完成？",
  },
  create_plan: {
    page: "计划",
    summary: "在聊天中直接新增并保存计划",
    Icon: CalendarPlus,
    scope:
      "每条消息可新建一项普通计划，支持单日、三天、周和月计划，可填写备注、星级和提醒。不会修改已有计划或新建持久计划。",
    condition:
      "默认关闭。开启后，在看板、多云对话或普通聊天中明确要求添加计划，回复成功即保存，无需二次确认。普通聊天还需开启「结合我的计划与戒烟情况」。定时任务不可用。",
    example: "帮我把明天去银行办卡加到计划里，设为 4 星，下午 3 点提醒我。",
  },
  read_history: {
    page: "历史",
    summary: "按日期或关键词查找过往记录",
    Icon: History,
    scope:
      "查已保存的多云日记，包括超出最近 30 篇或 4,000 字记忆范围的内容。开启「查看近期计划」还可查计划和备注。个人日记需在助手配置单独授权。",
    condition:
      "只在助手对话与看板接话中按需调用，需模型支持工具且输入预算至少 2,400 Token。一次可匹配 4 种说法，每页 1–4 条，每条最多 360 个字符，可翻页或续读。关闭后仍会保留近期多云记忆与聊天摘要。",
    example: "上个月的日记里，我在哪几天提到了搬家？帮我找找当时的计划。",
  },
  propose_reschedule: {
    page: "计划",
    summary: "预览日期和提醒，确认后再改期",
    Icon: CalendarClock,
    scope:
      "仅处理未完成且未手动删除的普通计划。原时间范围会改为指定日期的单日计划，提醒一起移动。持久计划不参与。",
    condition:
      "多云先查询计划，再给出改期草案。你可以补充要求或取消，点击确认后才执行。下一轮对话保存后或跨日后草案失效。若计划有变动，整批不改。关闭工具不会撤回已生成的草案。",
    example: "把上周没做完的两项计划改到明天，先让我看看。",
  },
  watchdog: {
    Icon: ShieldCheck,
    scope:
      "检查同一轮内的工具名和参数。参数顺序不影响判断，修改日期、关键词或页码可以继续查询。",
    condition:
      "同一批的重复请求只执行一次。失败后允许重试一次。计划、历史和戒烟记录还可复查一次，内容未变时提示使用已有结果。新一轮重新计数。",
    example:
      "每轮最多 3 次工具请求，包括重试、复查和拦截。用完后模型仍可直接回答。",
  },
  read_quit_summary: {
    page: "戒烟",
    summary: "查看无烟时长、少抽支数和节省金额",
    Icon: CigaretteOff,
    scope:
      "根据本轮无烟时长和戒烟档案估算少抽的支数和节省的金额，并列出最常见的 3 个诱发场景及出现次数。",
    condition: queryCondition,
    example: "这轮戒烟我坚持了多久，省了多少钱？",
  },
  ls: {
    summary: "查看当前会话的文件清单",
    Icon: Files,
    scope:
      "当前会话的图片、文档、表格和文本文件，仅列出名称、标识和大小等信息。",
    condition: "会话有附件且需要查找文件时按需调用。",
    example: "这段对话里我发过哪些附件？",
  },
  grep: {
    summary: "在文档和表格中查找关键词",
    Icon: FileSearch,
    scope: "搜索当前会话的文本、代码、文档文字和表格内容，不区分英文大小写。",
    condition: "需要定位关键词时调用，可根据返回的行号继续读取。",
    example: "帮我找到会议记录里提到预算的地方。",
  },
  read: {
    summary: "查看图片、文档和表格内容",
    Icon: BookOpen,
    scope:
      "读取当前会话的图片、PDF 页面、文字或代码行，也可按工作表和单元格范围读取数据。",
    condition:
      "新图片直接随问题发送。查看历史图片或 PDF 页面需使用视觉模型，长文本按行读取。",
    example: "请解释 PDF 第 2 页的图表。",
  },
  compact_context: {
    Icon: Minimize2,
    scope:
      "仅处理当前会话的旧摘要和较早消息。聊天模型按目标、事实与偏好、约束、进展、决定和下一步更新摘要。完整记录仍可在聊天中查看。",
    condition:
      "每次发送前检查输入预算，预留 20%（最多 16,384 Token）。预算未知时，历史超过 24 条或预计输入超过 12,000 Token 就会触发。",
    example:
      "从最新一轮往前保留完整对话，目标为输入预算的一半，最多 20,000 Token。预算未知时最多保留 12 条。压缩失败时保留旧摘要和能放下的近期原文。",
  },
  generate_title: {
    Icon: TextCursorInput,
    scope:
      "标题模型会收到首轮提问（question）和最终回答（answer），包括回答中引用的附件或个人记录内容。不额外发送附件、思考过程或工具结果。",
    condition:
      "开启后，新建普通聊天时会额外调用一次模型生成标题。继续聊天时不会改写标题。",
    example: "周末去杭州玩两天，怎么安排行程？",
  },
};

const modeLabels = { off: "已关闭", on_demand: "按需调用", auto: "自动调用" };

const careIcons: Record<string, LucideIcon> = {
  care_plan: CalendarDays,
  care_busy: ListChecks,
  care_streak: Repeat2,
  care_sleep: Moon,
  care_stress: HeartPulse,
  care_tired: BatteryLow,
  care_mood: CloudRain,
  care_delay: Hourglass,
};

const carePages = {
  计划总览: CalendarDays,
  持久计划: Repeat2,
  多云日记: BookOpen,
  我的日记: NotebookPen,
};

function careSources(tool: AiChatTool, personal: boolean) {
  if (tool.care?.source !== "diary")
    return [tool.name === "care_streak" ? "持久计划" : "计划总览"];
  return personal ? ["多云日记", "我的日记"] : ["多云日记"];
}

const planRules: Record<string, string> = {
  care_plan: "逾期检查",
  care_busy: "到期统计",
  care_streak: "连续漏打检查",
};

function CareGroups({
  entries,
  renderTable,
}: {
  entries: AiChatTool[];
  renderTable: (entries: AiChatTool[], label: string) => ReactNode;
}) {
  const groups = [
    {
      label: "计划",
      Icon: CalendarDays,
      items: entries.filter((item) => item.care?.source !== "diary"),
    },
    {
      label: "日记",
      Icon: BookOpen,
      items: entries.filter((item) => item.care?.source === "diary"),
    },
  ].filter(({ items }) => items.length);
  const [open, setOpen] = useState<string | null>(groups[0].label);
  return (
    <div className="flex flex-col gap-3">
      {groups.map(({ label, Icon, items }) => {
        const rules = items.filter((item) => item.care).length;
        const tools = items.length - rules;
        const counts = [tools && tools + " 个工具", rules && rules + " 条规则"]
          .filter(Boolean)
          .join(" · ");
        const enabled = items.filter((item) => item.mode !== "off").length;
        return (
          <Collapsible
            key={label}
            open={open === label}
            onOpenChange={(next) => setOpen(next ? label : null)}
            className="overflow-hidden rounded-xl border border-[var(--sidebar-edge)]"
          >
            <h2>
              <CollapsibleTrigger
                aria-label={label}
                className="flex w-full items-center gap-2 px-3 py-3 text-sm font-semibold hover:bg-muted/50 focus-visible:ring-inset @md/chat-more:px-4"
              >
                <ChevronDown
                  size={15}
                  aria-hidden="true"
                  className="text-muted-foreground"
                />
                <Icon size={17} aria-hidden="true" />
                {label}
                <span className="text-xs font-normal text-muted-foreground">
                  {counts}
                </span>
                <span className="ml-auto text-xs font-normal text-muted-foreground tabular-nums">
                  已开启 {enabled}/{items.length}
                </span>
              </CollapsibleTrigger>
            </h2>
            <CollapsibleContent>
              <div className="border-t border-[var(--sidebar-edge)]">
                {renderTable(items, label)}
              </div>
            </CollapsibleContent>
          </Collapsible>
        );
      })}
    </div>
  );
}

function toolFields(name: string) {
  const details = toolDetails[name];
  if (!details) return [];
  const labels =
    name === "watchdog"
      ? ["判断方式", "重试与复查", "调用上限"]
      : [
          name === "create_plan" ? "写入范围" : "读取范围",
          "调用条件",
          name === "compact_context" ? "原文保留规则" : "提问示例",
        ];
  return [details.scope, details.condition, details.example].map((value, i) => [
    labels[i],
    value,
  ]);
}

function CareDetails({
  tool,
  personal,
  status,
}: {
  tool: AiChatTool;
  personal: boolean;
  status?: string;
}) {
  const { care } = tool;
  const fields = care
    ? [
        [
          "感知来源",
          careSources(tool, personal).join("、") +
            (care.source === "plan"
              ? "。需开启「查看近期计划」，由内置规则直接检查计划记录。"
              : "。问候不引用正文，可在助手配置管理个人日记授权。"),
        ],
        ["触发条件", care.rule],
        ["搭话示例", care.example],
      ]
    : toolFields(tool.name);
  return (
    <CollapsibleContent
      role="region"
      aria-label={tool.label + "详情"}
      render={(props) => (
        <TableRow className="ai-chat-care-detail">
          <TableCell colSpan={5}>
            <div {...props} />
          </TableCell>
        </TableRow>
      )}
    >
      <div className="grid gap-4 bg-muted/30 p-4 text-[13px] leading-relaxed text-muted-foreground">
        <dl className="grid gap-4 @3xl/chat-more:grid-cols-[1fr_1.35fr_1fr] @3xl/chat-more:gap-6">
          {fields.map(([label, value]) => (
            <div key={label}>
              <dt className="mb-1 font-medium text-foreground">{label}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <code>{tool.name}</code>
          <Badge variant="secondary">
            {status
              ? "暂未生效"
              : care && tool.mode === "auto"
                ? "已开启"
                : modeLabels[tool.mode]}
          </Badge>
          {care && (
            <p>
              需配置聊天模型并允许主动搭话。触发检查不调用模型、Skills 或 MCP。
            </p>
          )}
        </div>
      </div>
    </CollapsibleContent>
  );
}

function ToolDetails({
  tool,
  status,
  children,
  onClose,
}: {
  tool: AiChatTool;
  status?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const fields = toolFields(tool.name);
  return (
    <Modal title={tool.label} onClose={onClose}>
      <div className="flex flex-col gap-4 p-5 sm:p-6">
        <div className="flex items-center justify-between gap-2">
          <code className="text-xs text-muted-foreground">{tool.name}</code>
          <Badge variant="secondary">
            {status ? "暂未生效" : modeLabels[tool.mode]}
          </Badge>
        </div>
        {status && <p className="text-muted-foreground">{status}</p>}
        {fields.length > 0 && (
          <dl className="flex flex-col gap-4 text-sm">
            {fields.map(([label, value]) => (
              <div className="grid gap-1" key={label}>
                <dt className="font-medium">{label}</dt>
                <dd className="leading-relaxed text-muted-foreground">
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        )}
        {tool.name === "compact_context" && (
          <p className="rounded-lg bg-muted p-3 text-sm leading-relaxed">
            始终跟随当前聊天模型。打开聊天轨迹中的「上下文压缩」，可查看触发条件、保留条数、实际提示词和生成的摘要。
          </p>
        )}
        {children}
      </div>
    </Modal>
  );
}

function ExtensionModelSelect({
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
  const { groups, selected } = useChatModels(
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
      <FieldLabel htmlFor={id}>执行模型</FieldLabel>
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

function PromptEditor({
  extension,
  disabled,
  save,
}: {
  extension: Extract<AiChatTool["extension"], { name: "generate_title" }>;
  disabled: boolean;
  save: (patch: AiChatToolPatch) => Promise<void>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(extension.prompt);
  const changed = draft.trim() !== extension.prompt;
  return (
    <Field>
      <FieldLabel htmlFor={id}>系统提示词</FieldLabel>
      <Textarea
        id={id}
        disabled={disabled}
        maxLength={4000}
        className="max-h-56 min-h-32"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
      />
      <FieldDescription>
        修改后点击保存，下一次调用生效。恢复默认后也需要保存。
      </FieldDescription>
      <div className="flex justify-between gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || draft === extension.defaultPrompt}
          onClick={() => setDraft(extension.defaultPrompt)}
        >
          恢复默认
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={disabled || !changed || !draft.trim()}
          onClick={() =>
            void save({
              name: extension.name,
              prompt:
                draft.trim() === extension.defaultPrompt ? "" : draft.trim(),
            })
          }
        >
          {changed ? "保存提示词" : "已保存"}
        </Button>
      </div>
    </Field>
  );
}

export function useToolCatalog(visible: boolean, onUnauthorized: () => void) {
  const catalog = useChatCatalog(visible, listChatTools, onUnauthorized);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  async function save(patch: AiChatToolPatch) {
    setSaving(true);
    setError("");
    try {
      catalog.setItems(await updateChatTool(patch));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
    }
  }
  return { ...catalog, saving, error, setError, save };
}

const toolGroups = {
  system: "界面感知",
  attachments: "会话附件",
};

function toolCategory({ group, name }: AiChatTool) {
  if (!group) return "";
  const page = toolDetails[name]?.page;
  return page ? `${toolGroups[group]} / ${page}` : toolGroups[group];
}

type ToolFilter = {
  id: string;
  label: string;
  Icon: LucideIcon;
  entries: AiChatTool[];
};

type FilterGroup = { title: string; filters: ToolFilter[] };

function ToolFilterGroup({ title, filters }: FilterGroup) {
  const items = filters.map(({ id, label, Icon, entries }) => (
    <DropdownMenuRadioItem
      key={id}
      value={id}
      className="gap-1.5 pr-7"
      closeOnClick
    >
      <Icon aria-hidden="true" />
      {id === "system" ? "全部界面" : label}
      <span className="ml-auto text-xs text-muted-foreground tabular-nums">
        {entries.length}
      </span>
    </DropdownMenuRadioItem>
  ));
  if (!title) return <DropdownMenuGroup>{items}</DropdownMenuGroup>;

  return (
    <>
      <DropdownMenuSeparator />
      <Collapsible
        defaultOpen
        render={<DropdownMenuGroup aria-label={title} />}
      >
        <DropdownMenuItem
          nativeButton
          closeOnClick={false}
          render={<CollapsibleTrigger />}
          className="w-full justify-between text-xs font-medium text-muted-foreground"
        >
          {title}
          <ChevronDown aria-hidden="true" />
        </DropdownMenuItem>
        <CollapsibleContent className="*:pl-4">{items}</CollapsibleContent>
      </Collapsible>
    </>
  );
}

function careFilters(tools: AiChatTool[], personal: boolean): FilterGroup[] {
  const pages = Object.entries(carePages).map(([page, Icon]) => ({
    id: page,
    label: page,
    Icon,
    entries: tools.filter((tool) => careSources(tool, personal).includes(page)),
  }));
  return [
    {
      title: "",
      filters: [
        { id: "all", label: "全部界面", Icon: LayoutGrid, entries: tools },
        ...pages.filter(({ entries }) => entries.length),
      ],
    },
  ];
}

function toolFilters(tools: AiChatTool[]) {
  const system = tools.filter((tool) => tool.group === "system");
  const pages = Object.entries(toolPages).map(([page, Icon]) => ({
    id: page,
    label: page,
    Icon,
    entries: system.filter((tool) => toolDetails[tool.name]?.page === page),
  }));
  const byPage = [
    ...pages.flatMap(({ entries }) => entries),
    ...system.filter((tool) => !toolDetails[tool.name]?.page),
  ];
  const other = tools.filter((tool) => tool.group !== "system");
  const attachments = other.filter((tool) => tool.group === "attachments");
  const groups: FilterGroup[] = [
    {
      title: "",
      filters: [
        {
          id: "all",
          label: "全部",
          Icon: LayoutGrid,
          entries: [...byPage, ...other],
        },
      ],
    },
    {
      title: toolGroups.system,
      filters: [
        {
          id: "system",
          label: toolGroups.system,
          Icon: PanelsTopLeft,
          entries: byPage,
        },
        ...pages,
      ],
    },
    {
      title: "聊天",
      filters: [
        {
          id: "attachments",
          label: toolGroups.attachments,
          Icon: Paperclip,
          entries: attachments,
        },
      ],
    },
  ];
  return groups
    .map(({ title, filters }) => ({
      title,
      filters: filters.filter(({ entries }) => entries.length),
    }))
    .filter(({ filters }) => filters.length);
}

const extensionKinds = {
  generate_title: "Prompt",
  compact_context: "Context Management",
  watchdog: "Guardrail",
};

const sections = {
  tools: {
    category: "工具",
    title: "内置工具",
    intro: "点击工具行查看详情，开关自动保存。",
  },
  care: {
    category: "主动感知",
    title: "主动感知",
    intro:
      "聊天时按需使用工具。规则在总览登录问候或定时搭话时检查，每天最多关心一次，同类话题间隔 7 天。",
  },
  extensions: {
    category: "扩展",
    title: "系统扩展",
    intro: "配置标题生成，查看上下文管理和重复调用保护的运行规则。",
  },
};
export default function AiChatToolsPanel({
  section,
  catalog,
  visible,
  search,
  config,
}: {
  section: keyof typeof sections;
  catalog: ReturnType<typeof useToolCatalog>;
  visible: boolean;
  search: string;
  config: MascotSettingsState;
}) {
  const headingId = useId();
  const {
    items: tools,
    loadError,
    retry,
    saving,
    error,
    setError,
    save,
  } = catalog;
  const [selectedGroup, setSelectedGroup] = useState("all");
  const [expandedCare, setExpandedCare] = useState<string>();
  const [detailName, setDetailName] = useState<string>();
  if (!visible) return null;
  const detail = tools?.find((t) => t.name === detailName);
  const { category, title, intro } = sections[section];
  const personal = config.settings?.personalDiaryAccess === true;
  const tuning =
    config.settings &&
    personalityTuning(
      config.settings.personality,
      config.settings.personalityOverrides,
    );
  const paused =
    tuning && !tuning.proactive
      ? "当前性格「" + tuning.label + "」已关闭主动搭话，可在「性格」中开启。"
      : config.settings && config.providers && !config.bound
        ? "请先配置聊天模型，主动感知才会生效。"
        : "";
  const disabled = (name: string) =>
    tools?.some((t) => t.name === name && t.mode === "off");
  function status(tool: AiChatTool) {
    if (tool.mode === "off") return;
    if (tool.care && paused) return paused;
    if (
      (tool.care?.source === "plan" || tool.name === "propose_reschedule") &&
      disabled("read_plans")
    )
      return "需先开启「查看近期计划」";
    if (tool.name === "propose_reschedule" && disabled("read_history"))
      return "需先开启「历史检索」";
  }
  const isCare = section === "care";
  const items = tools?.filter((tool) => {
    if (isCare) return !!tool.care || toolDetails[tool.name]?.page === "计划";
    if (section === "extensions") return !!tool.extension;
    return !tool.care && !tool.extension;
  });
  const matches = items?.filter((tool) => {
    const { name, label, description, care } = tool;
    return matchesCatalog(
      search,
      name,
      label,
      description,
      toolCategory(tool),
      ...(isCare ? careSources(tool, personal) : []),
      isCare ? (care ? "Rule" : "Tool") : "",
      care?.source === "diary" ? "关键词匹配" : "",
      care?.source === "plan" ? (planRules[name] ?? "") : "",
      care?.source === "plan" ? "查看近期计划 read_plans" : "",
      care?.rule ?? "",
      care?.example ?? "",
      toolDetails[name]?.scope ?? "",
      toolDetails[name]?.summary ?? "",
    );
  });
  const groups =
    !matches?.length || section === "extensions"
      ? []
      : isCare
        ? careFilters(matches, personal)
        : toolFilters(matches);
  const filters = groups.flatMap((group) => group.filters);
  const active = filters.find(({ id }) => id === selectedGroup) ?? filters[0];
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

  function detailsTrigger({ name, label }: AiChatTool) {
    return (
      <Button
        type="button"
        variant="link"
        className="absolute inset-0 size-full rounded-[inherit] focus-visible:ring-inset"
        aria-label={`${category}详情：${label}`}
        aria-haspopup="dialog"
        disabled={saving}
        onClick={() => {
          setError("");
          setDetailName(name);
        }}
      />
    );
  }

  function toggle({ name, label, mode, care, extension }: AiChatTool) {
    if (name === "compact_context" || name === "watchdog")
      return <Badge variant="secondary">始终启用</Badge>;
    const enabledMode = extension || care ? "auto" : "on_demand";
    return (
      <Switch
        aria-label={label}
        aria-describedby={`${headingId}-${name}`}
        checked={mode !== "off"}
        disabled={saving}
        onCheckedChange={(checked) =>
          void save({ name, mode: checked ? enabledMode : "off" })
        }
      />
    );
  }

  function renderRow(tool: AiChatTool) {
    const { name, label, group, description } = tool;
    const Icon = careIcons[name] ?? toolDetails[name]?.Icon ?? Wrench;
    const note = status(tool);
    const title = (
      <>
        <span className="ai-chat-catalog-icon">
          <Icon size={17} aria-hidden="true" data-tool={name} />
        </span>
        {label}
      </>
    );
    return (
      <TableRow key={name} data-group={group} className="relative">
        <TableCell>
          {isCare ? (
            <CollapsibleTrigger
              aria-label={`主动感知详情：${label}`}
              className="flex items-center gap-2 font-medium after:absolute after:inset-0"
            >
              <ChevronDown
                size={14}
                className="text-muted-foreground"
                aria-hidden="true"
              />
              {title}
            </CollapsibleTrigger>
          ) : (
            <>
              {detailsTrigger(tool)}
              <div className="flex items-center gap-2.5 font-medium">
                {title}
              </div>
            </>
          )}
        </TableCell>
        <TableCell>
          {isCare
            ? careSources(tool, personal).map((page) => (
                <div key={page}>{page}</div>
              ))
            : toolCategory(tool)}
        </TableCell>
        <TableCell>
          <ChatCatalogKind kind={tool.care ? "Rule" : "Tool"} />
        </TableCell>
        <TableCell
          id={`${headingId}-${name}`}
          className="whitespace-normal wrap-anywhere"
        >
          {isCare && name === "read_plans"
            ? "查看今天和三天计划的进度。计划提醒需开启此工具，不会自动创建计划或改期。"
            : (toolDetails[name]?.summary ?? description)}
          {note && !(tool.care && paused) && <p>{note}</p>}
        </TableCell>
        <TableCell>{toggle(tool)}</TableCell>
      </TableRow>
    );
  }

  function renderFilter() {
    const filterLabel = isCare ? "感知界面" : "工具分类";
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`${filterLabel}：${active.label}，${active.entries.length} 项`}
          render={
            <Button
              variant={isCare ? "outline" : "ghost"}
              size="sm"
              className={
                isCare ? "w-36 justify-between" : "-mx-2.5 w-36 justify-between"
              }
            />
          }
        >
          {!isCare && active.id === "all" ? "全部分类" : active.label}
          <ChevronDown data-icon="inline-end" aria-hidden="true" />
        </DropdownMenuTrigger>
        <DropdownMenuContent aria-label={filterLabel}>
          <DropdownMenuRadioGroup
            value={active.id}
            onValueChange={setSelectedGroup}
          >
            {groups.map(({ title, filters }) => (
              <ToolFilterGroup key={title} title={title} filters={filters} />
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  function renderTable(entries: AiChatTool[], label: string) {
    return (
      <Table className="ai-chat-tool-table" aria-label={label + " · " + title}>
        <TableHeader>
          <TableRow>
            <TableHead>{isCare ? "功能名称" : "工具名称"}</TableHead>
            <TableHead>{isCare ? "所属界面" : renderFilter()}</TableHead>
            <TableHead>{isCare ? "类型" : "技术标签"}</TableHead>
            <TableHead>{isCare ? "用途" : "说明"}</TableHead>
            <TableHead>启用</TableHead>
          </TableRow>
        </TableHeader>
        {isCare ? (
          entries.map((tool) => (
            <Collapsible
              key={tool.name}
              render={<TableBody />}
              open={expandedCare === tool.name}
              onOpenChange={(open) =>
                setExpandedCare(open ? tool.name : undefined)
              }
            >
              {renderRow(tool)}
              <CareDetails
                tool={tool}
                personal={personal}
                status={status(tool)}
              />
            </Collapsible>
          ))
        ) : (
          <TableBody>{entries.map(renderRow)}</TableBody>
        )}
      </Table>
    );
  }

  function renderExtensions(items: AiChatTool[]) {
    return (
      <ul className="ai-chat-catalog" aria-label={category + "列表"}>
        {items.map((tool) => {
          const { name, label, description } = tool;
          const Icon = toolDetails[name]?.Icon ?? Wrench;
          if (!tool.extension) return null;
          return (
            <ChatCatalogCard
              key={name}
              kind={extensionKinds[tool.extension.name]}
              trigger={detailsTrigger(tool)}
              icon={<Icon size={19} aria-hidden="true" />}
              title={<h2>{label}</h2>}
              toggle={toggle(tool)}
            >
              <p id={`${headingId}-${name}`}>
                {toolDetails[name]?.summary ?? description}
              </p>
              {tool.extension.name === "compact_context" && (
                <p className="mt-2">跟随聊天模型 · 系统管理</p>
              )}
              {tool.extension.name === "generate_title" && (
                <p className="mt-2 break-all">
                  {tool.binding
                    ? tool.binding.providerId + " · " + tool.binding.model
                    : "跟随聊天模型"}{" "}
                  ·{" "}
                  {tool.extension.prompt === tool.extension.defaultPrompt
                    ? "默认提示词"
                    : "自定义提示词"}
                </p>
              )}
            </ChatCatalogCard>
          );
        })}
      </ul>
    );
  }

  return (
    <section aria-labelledby={headingId}>
      <header
        className={section === "tools" ? "sr-only" : "ai-chat-catalog-heading"}
      >
        {isCare && matches?.length ? (
          <div className="flex items-center justify-between gap-2">
            <h1 id={headingId}>{title}</h1>
            {renderFilter()}
          </div>
        ) : (
          <h1 id={headingId}>{title}</h1>
        )}
        <p>
          {section === "tools" && items
            ? `已启用 ${items.filter(({ mode }) => mode !== "off").length} 项，共 ${items.length} 项 · 下条消息生效`
            : intro}
        </p>
        {section === "care" && paused && <p role="note">{paused}</p>}
        {!detail && savingMessage}
      </header>
      {!detail && errorMessage}
      {!tools && !loadError && <PageLoading>正在加载{category}…</PageLoading>}
      {matches?.length ? (
        section === "extensions" ? (
          renderExtensions(matches)
        ) : isCare ? (
          <CareGroups
            key={active.id + search.trim()}
            entries={active.entries}
            renderTable={renderTable}
          />
        ) : (
          <div className="overflow-hidden rounded-xl border border-[var(--sidebar-edge)]">
            {renderTable(active.entries, active.label)}
          </div>
        )
      ) : (
        matches && <ChatCatalogNoResults />
      )}
      {detail && (
        <ToolDetails
          tool={detail}
          status={status(detail)}
          onClose={() => setDetailName(undefined)}
        >
          {detail.extension?.name === "generate_title" && (
            <FieldGroup>
              <ExtensionModelSelect
                config={config}
                binding={detail.binding}
                disabled={saving || detail.mode === "off"}
                onChange={(next) =>
                  void save({ name: "generate_title", ...next })
                }
              />
              <PromptEditor
                key={detail.extension.prompt}
                extension={detail.extension}
                disabled={saving || detail.mode === "off"}
                save={save}
              />
            </FieldGroup>
          )}
          {savingMessage}
          {errorMessage}
        </ToolDetails>
      )}
    </section>
  );
}
