import PageLoading from "./PageLoading";
import FeishuReminderExtension, {
  matchesReminderExtension,
  type ReminderExtensionState,
} from "./FeishuReminderExtension";
import MascotExtensions, {
  DiaryExtensions,
  matchesMascotExtensions,
  matchingDiaryExtensions,
} from "./MascotExtensions";
import QuitAdviceExtension, {
  matchesAdviceExtension,
} from "./QuitAdviceExtension";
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
  Pencil,
  History,
  CalendarClock,
  ShieldCheck,
  ListTree,
  Minimize2,
  CigaretteOff,
  Files,
  FileSearch,
  BookOpen,
  Settings,
  Sparkles,
  Terminal,
  TextCursorInput,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import type { AiChatTool, AiChatToolPatch } from "../../shared/contracts";
import type { ActiveChatModel } from "./aiChatModels";

import { matchesCatalog } from "./chatCatalog";
import { boardTools, type BoardToolName } from "../../shared/boardTools";
import { boardCatalog } from "./boardToolCatalog";
import {
  ChatCatalogCard,
  ChatCatalogKind,
  ChatCatalogNoResults,
} from "./ChatCatalogCard";
import ChatExtensionPrinciple, {
  CompactionWindow,
} from "./ChatExtensionPrinciple";
import { PrincipleModal } from "./ChatPrinciple";
import ChatToolDefinition, { hasToolDefinition } from "./ChatToolDefinition";
import ChatToolPrinciple, { toolGuides } from "./ChatToolPrinciple";
import ModelSelectField from "./ModelSelectField";
import type { useToolCatalog } from "./useChatCatalog";
import type { MascotSettingsState } from "./useMascotSettings";

const queryCondition =
  "开启后，普通聊天和多云会在需要时查询。普通聊天还需开启「结合我的计划与戒烟情况」。";

const toolPages = {
  计划总览: LayoutGrid,
  戒烟: CigaretteOff,
  历史: History,
};

export const toolDetails: Record<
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
  ...Object.fromEntries(
    boardCatalog.map(({ name, details }) => [name, details]),
  ),
  read_plans: {
    page: "计划总览",
    summary: "查看今天和三天计划的任务进度",
    Icon: CalendarCheck,
    scope:
      "按看板顺序先列今天、再列三天计划的标题和完成状态，合计最多 6 条。关闭后，历史检索将排除计划，总览查询、已有计划的修改和改期草案也会暂停。",
    condition: queryCondition,
    example: "今天还有哪些任务没完成？",
  },
  create_plan: {
    page: "计划总览",
    summary: "在聊天中直接新增并保存计划",
    Icon: CalendarPlus,
    scope:
      "每条消息可新建一项普通计划，支持单日、三天、周和月计划，可填写备注、标签、星级和提醒。不会修改已有计划或新建持久计划。",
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
    page: "计划总览",
    summary: "预览日期和提醒，确认后再改期",
    Icon: CalendarClock,
    scope:
      "每次最多预览 6 项未完成的普通计划，排除已删除、已搁置和持久计划。确认后改为指定日期的单日计划，提醒一起移动。",
    condition:
      "需开启「查看近期计划」和「历史检索」。多云先查询计划，再给出草案。你可以补充要求或取消，点击确认后才执行。下一轮对话保存后或跨日后草案失效。若计划有变动，整批不改。关闭工具不会撤回已生成的草案。",
    example: "把上周没做完的两项计划改到明天，先让我看看。",
  },
  tool_summary: {
    Icon: ListTree,
    scope:
      "普通聊天里，助手每连续调用一批工具，回复中就会出现一行摘要。展开可查看每次调用的中文用途、工具原名和执行状态。",
    condition:
      "程序根据执行记录统计次数。模型写出的进度说明仍显示为正文。生成摘要无需再请求模型，也不额外消耗 Token。",
    example:
      "同一段里调用两次 read，会显示「读取附件 2 次」。即使读的是同一个文件，也按两次调用计数。",
  },
  watchdog: {
    Icon: ShieldCheck,
    scope:
      "同一条消息可以多次调用工具，没有固定的总次数上限。只有工具名和参数都相同才算重复。换日期、关键词或页码都可以继续查。",
    condition:
      "同一批里的相同请求只执行一次。失败后可以重试一次。计划、历史和戒烟记录还可以复查一次，内容没变时提醒模型使用已有结果。",
    example:
      "拦截跨批次的重复请求时，系统会先提醒模型使用已有结果。如果一整批都是已提醒过的重复请求，系统就会停止本轮生成。同批的新查询照常执行。",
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
  skill: {
    summary: "加载技能完整说明和参考文件",
    Icon: Settings,
    scope:
      "按名称加载技能完整说明，结果以 DSH 的 skill_content 格式包装；指定 path 可读取包内参考文件，长文按 offset 续读。只返回说明文字，不执行脚本，也不增加工具权限。",
    condition:
      "会话有可用技能时由系统自动提供，没有开关。模型先加载技能说明，再按需读取参考文件。",
    example: "帮我用全文写作技能写一篇关于时间管理的文章。",
  },
  run_skill: {
    summary: "在沙盒中执行命令、抓取网页和生成文件",
    Icon: Terminal,
    scope:
      "在一次性断网沙盒中执行 commands 并交付 outputs 列出的文件。可按 name 挂载本轮已读取的技能包，用 files 提交临时脚本，用 inputs 读取已有文件，或用 webUrl 抓取公开网页。单次共用 90 秒，结束后销毁。",
    condition:
      "仅在支持沙盒的普通聊天中由系统自动提供，没有开关。网页抓取只支持单个公网 HTTPS 域名和同域资源。",
    example: "查一下现在的美元兑人民币汇率，再算 16 美元是多少。",
  },
  compact_context: {
    Icon: Minimize2,
    scope:
      "摘要模型会读取本会话的旧摘要和较早的消息。默认使用全局模型，未设置时沿用当前聊天模型。可在「个人设置 → 模型供应商 → 模型分配」中单独选择。每次生成摘要都会额外消耗 Token，聊天记录仍保留原文。",
    condition:
      "系统会在发送前检查上下文占用。超过阈值时，先压缩历史，再回答本轮问题。若模型在回答前报告超限，系统会尝试应急压缩并重试一次。",
    example:
      "系统从最新消息往前选取要保留的原文。较早的消息会与上次的摘要合并，供后续对话使用。",
  },
  generate_title: {
    Icon: TextCursorInput,
    scope:
      "开启后，系统会把已保存的标题提示词和首轮问答发给所选模型，额外消耗 Token。回答中引用的附件内容或个人记录也会一并发送。",
    condition:
      "你新建普通聊天（newChat）并开启此功能（auto）时，程序会等助手答完第一轮，再调用 generateChatTitle。续聊、定时聊天和多云对话都会跳过这一步。",
    example: "你好！周末去杭州玩两天，怎么安排行程？",
  },
};

const modeLabels = { off: "已关闭", on_demand: "按需调用", auto: "自动调用" };

export function alwaysEnabled(name: string) {
  return (
    name === "compact_context" || name === "watchdog" || name === "tool_summary"
  );
}

export function toolStatus(
  tool: AiChatTool,
  tools: AiChatTool[] | null | undefined,
) {
  if (tool.mode === "off") return;
  const disabled = (name: string) =>
    tools?.some((entry) => entry.name === name && entry.mode === "off");
  const access = boardTools[tool.name as BoardToolName]?.access;
  if (
    (tool.name === "propose_reschedule" ||
      access === "task" ||
      access === "read") &&
    disabled("read_plans")
  )
    return "需先开启「查看近期计划」";
  if (access === "task" && disabled("read_plan_board"))
    return "需先开启「查看计划总览」";
  if (tool.name === "propose_reschedule" && disabled("read_history"))
    return "需先开启「历史检索」";
}

function toolFields(name: string) {
  const details = toolDetails[name];
  if (!details) return [];
  if (name === "generate_title") return [["发送内容", details.scope]];
  if (name === "tool_summary")
    return [
      ["显示位置", details.scope],
      ["生成方式", details.condition],
      ["计数示例", details.example],
    ];
  const labels =
    name === "watchdog"
      ? ["判断方式", "重试与复查", "何时停止"]
      : [
          name === "create_plan"
            ? "写入范围"
            : Object.hasOwn(boardTools, name) || name === "run_skill"
              ? "使用范围"
              : "读取范围",
          "调用条件",
          name === "compact_context" ? "原文保留规则" : "提问示例",
        ];
  return [details.scope, details.condition, details.example].map((value, i) => [
    labels[i],
    value,
  ]);
}

export function ToolDetails({
  activeModel,
  tool,
  status,
  toggle,
  save,
  saving,
  initialEditing,
  children,
  onClose,
}: {
  activeModel: ActiveChatModel;
  tool: AiChatTool;
  status?: string;
  toggle?: ReactNode;
  save?: (patch: AiChatToolPatch) => Promise<boolean>;
  saving?: boolean;
  initialEditing?: boolean;
  children: ReactNode;
  onClose: () => void;
}) {
  const fields = toolFields(tool.name);
  const guide = toolGuides[tool.name];
  const showDefinition = !tool.extension && hasToolDefinition(tool);
  const [editing, setEditing] = useState(initialEditing ?? false);
  return (
    <PrincipleModal
      title={tool.label}
      onClose={onClose}
      extraAction={
        showDefinition && save ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-17"
            disabled={saving || editing}
            onClick={() => setEditing(true)}
          >
            编辑
          </Button>
        ) : undefined
      }
      backLabel={
        tool.extension
          ? tool.name === "generate_title"
            ? "返回设置"
            : "返回详情"
          : undefined
      }
      principle={
        tool.extension ? (
          <ChatExtensionPrinciple
            activeModel={activeModel}
            extension={tool.extension}
            details={toolDetails[tool.name]}
          />
        ) : (
          guide && (
            <ChatToolPrinciple
              name={tool.name}
              question={toolDetails[tool.name].example}
              guide={guide}
            />
          )
        )
      }
    >
      <div className="flex min-h-full flex-col gap-4 p-5 sm:p-6">
        <div className="flex flex-wrap items-center gap-2">
          {showDefinition ? (
            <h3 className="flex-1 text-sm font-medium">函数定义</h3>
          ) : (
            <code className="mr-auto text-xs text-muted-foreground">
              {tool.name}
            </code>
          )}
          <Badge variant="secondary">
            {status
              ? "暂未生效"
              : tool.fixed
                ? "固定工具"
                : alwaysEnabled(tool.name)
                  ? "始终启用"
                  : modeLabels[tool.mode]}
          </Badge>
          {toggle}
        </div>
        {status && <p className="text-muted-foreground">{status}</p>}
        {showDefinition && (
          <ChatToolDefinition
            tool={tool}
            save={save}
            saving={saving}
            editing={editing}
            onEditingChange={setEditing}
          />
        )}
        {tool.extension?.name === "compact_context" && (
          <CompactionWindow
            activeModel={activeModel}
            defaults={tool.extension.defaults}
          />
        )}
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
        {toggle && (
          <p className="rounded-lg bg-muted p-3 text-sm leading-relaxed">
            开关自动保存，从下一条消息起生效。查看原理和源码不会调用工具。
          </p>
        )}
        {tool.name === "compact_context" && (
          <p className="rounded-lg bg-muted p-3 text-sm leading-relaxed">
            在聊天的「轨迹」里打开「上下文压缩」，可以查看触发原因、保留条数、实际提示词和摘要。
          </p>
        )}
        {tool.name === "watchdog" && (
          <p className="rounded-lg bg-muted p-3 text-sm leading-relaxed">
            检查由程序自动完成，无需额外调用模型。发送下一条消息时，去重记录会清空。
          </p>
        )}
        {tool.name === "tool_summary" && (
          <p className="rounded-lg bg-muted p-3 text-sm leading-relaxed">
            点「原理」试着展开示例，查看对应源码。要核对某次真实调用的参数和结果，请打开那次聊天的「轨迹」。
          </p>
        )}
        {children}
      </div>
    </PrincipleModal>
  );
}

export function PromptEditor({
  extension,
  disabled,
  save,
}: {
  extension: Extract<AiChatTool["extension"], { name: "generate_title" }>;
  disabled: boolean;
  save: (patch: AiChatToolPatch) => Promise<boolean>;
}) {
  const id = useId();
  const [draft, setDraft] = useState(extension.prompt);
  const changed = draft.trim() !== extension.prompt;
  return (
    <Field className="flex-1">
      <FieldLabel htmlFor={id}>系统提示词</FieldLabel>
      <Textarea
        id={id}
        disabled={disabled}
        maxLength={4000}
        className="min-h-32 flex-1 resize-none field-sizing-fixed"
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

const toolGroups = {
  system: "界面感知",
  attachments: "会话附件",
  fixed: "固定工具",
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
      <span className="truncate">{id === "system" ? "全部界面" : label}</span>
      <span className="ml-auto shrink-0 text-xs text-muted-foreground tabular-nums">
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
          <span className="truncate">{title}</span>
          <ChevronDown aria-hidden="true" />
        </DropdownMenuItem>
        <CollapsibleContent className="*:pl-4">{items}</CollapsibleContent>
      </Collapsible>
    </>
  );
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
  const fixed = other.filter((tool) => tool.group === "fixed");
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
        {
          id: "fixed",
          label: toolGroups.fixed,
          Icon: Sparkles,
          entries: fixed,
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

export const extensionKinds = {
  generate_title: "Prompt",
  compact_context: "Context Management",
  watchdog: "Guardrail",
  tool_summary: "Observability",
};

const sections = {
  tools: {
    category: "工具",
    title: "内置工具",
    intro:
      "点击工具行查看说明和配置，开关自动保存。固定工具由系统提供，开关保持开启且不能关闭。",
  },
  extensions: {
    category: "扩展",
    title: "扩展",
    intro: "管理用户扩展和系统扩展，开关自动保存。",
  },
};
export default function AiChatToolsPanel({
  activeModel,
  section,
  catalog,
  visible,
  search,
  config,
  reminders,
  onOpenDefaults,
  onOpenDiary,
  onUnauthorized,
}: {
  activeModel: ActiveChatModel;
  section: keyof typeof sections;
  catalog: ReturnType<typeof useToolCatalog>;
  visible: boolean;
  search: string;
  config: MascotSettingsState;
  reminders: ReminderExtensionState;
  onOpenDefaults: () => void;
  onOpenDiary: () => void;
  onUnauthorized: () => void;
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
  const [detailName, setDetailName] = useState<string>();
  const [detailEdit, setDetailEdit] = useState(false);
  if (!visible) return null;
  const detail = tools?.find((t) => t.name === detailName);
  const { category, title, intro } = sections[section];
  const compression = config.settings?.featureModels?.compaction;
  const inheritLabel = config.settings?.providerId
    ? "跟随默认"
    : "跟随聊天模型";
  const status = (tool: AiChatTool) => toolStatus(tool, tools);
  const userSearch = matchesCatalog(search, "用户扩展") ? "" : search;
  const systemSearch =
    section === "extensions" && matchesCatalog(search, "系统扩展")
      ? ""
      : search;
  const diaries =
    section === "extensions" ? matchingDiaryExtensions(systemSearch) : [];
  const userMatches = section === "extensions" && {
    reminder: matchesReminderExtension(userSearch),
    advice: matchesAdviceExtension(userSearch),
    ...matchesMascotExtensions(userSearch, config.settings),
  };
  const showUserExtensions =
    userMatches && Object.values(userMatches).some(Boolean);
  const items = tools?.filter((tool) =>
    section === "extensions" ? !!tool.extension : !tool.extension,
  );
  const matches = items?.filter((tool) => {
    const { name, label, description } = tool;
    return matchesCatalog(
      systemSearch,
      name,
      label,
      description,
      toolCategory(tool),
      tool.extension ? extensionKinds[tool.extension.name] : "Tool",
      toolDetails[name]?.scope ?? "",
      toolDetails[name]?.summary ?? "",
    );
  });
  const groups =
    !matches?.length || section === "extensions" ? [] : toolFilters(matches);
  const filters = groups.flatMap((group) => group.filters);
  const active = filters.find(({ id }) => id === selectedGroup) ?? filters[0];
  const savingMessage = (saving ||
    (section === "extensions" && config.saving)) && (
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
          setDetailEdit(false);
          setDetailName(name);
        }}
      />
    );
  }

  function toggle({ name, label, mode, extension, fixed }: AiChatTool) {
    if (fixed)
      return (
        <Switch
          aria-label={`${label}（固定工具，不可关闭）`}
          aria-describedby={`${headingId}-${name}`}
          checked
          disabled
        />
      );
    if (alwaysEnabled(name)) return <Badge variant="secondary">始终启用</Badge>;
    const enabledMode = extension ? "auto" : "on_demand";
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
    const Icon = toolDetails[name]?.Icon ?? Wrench;
    const note = status(tool);
    const shownDescription =
      tool.customized &&
      tool.defaultDescription !== undefined &&
      tool.description !== tool.defaultDescription
        ? tool.description
        : (toolDetails[name]?.summary ?? description);
    const title = (
      <>
        <span className="ai-chat-catalog-icon">
          <Icon size={17} aria-hidden="true" data-tool={name} />
        </span>
        {label}
      </>
    );
    return (
      <TableRow
        key={name}
        data-group={group}
        className="relative cursor-pointer"
      >
        <TableCell>
          {detailsTrigger(tool)}
          <div className="flex items-center gap-2.5 font-medium">{title}</div>
        </TableCell>
        <TableCell className="whitespace-normal wrap-anywhere">
          <code className="font-mono text-xs">{name}</code>
        </TableCell>
        <TableCell>{toolCategory(tool)}</TableCell>
        <TableCell>
          <ChatCatalogKind kind="Tool" />
        </TableCell>
        <TableCell
          id={`${headingId}-${name}`}
          className="whitespace-normal wrap-anywhere"
        >
          {shownDescription}
          {note && <p>{note}</p>}
        </TableCell>
        <TableCell>
          <div className="relative flex items-center justify-center gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label={`编辑工具：${label}`}
              title="编辑"
              disabled={saving}
              onClick={() => {
                setError("");
                setDetailName(name);
                setDetailEdit(true);
              }}
            >
              <Pencil aria-hidden="true" />
            </Button>
            {toggle(tool)}
          </div>
        </TableCell>
      </TableRow>
    );
  }

  function renderFilter() {
    const filterLabel = "工具分类";
    return (
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={`${filterLabel}：${active.label}，${active.entries.length} 项`}
          render={
            <Button
              variant="ghost"
              size="sm"
              className="-mx-2.5 w-40 justify-between"
            />
          }
        >
          <span className="truncate">
            {active.id === "all" ? "全部分类" : active.label}
          </span>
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
    const categories = new Map<string, AiChatTool[]>();
    for (const tool of entries) {
      const name =
        toolDetails[tool.name]?.page ?? (toolCategory(tool) || "其他");
      const rows = categories.get(name);
      if (rows) rows.push(tool);
      else categories.set(name, [tool]);
    }

    return (
      <Table className="ai-chat-tool-table" aria-label={label + " · " + title}>
        <TableHeader>
          <TableRow>
            <TableHead>工具名称</TableHead>
            <TableHead>英文名称</TableHead>
            <TableHead>{renderFilter()}</TableHead>
            <TableHead>技术标签</TableHead>
            <TableHead>说明</TableHead>
            <TableHead>启用</TableHead>
          </TableRow>
        </TableHeader>
        {Array.from(categories, ([name, rows]) => (
          <TableBody key={name}>
            <TableRow>
              <TableHead scope="rowgroup" colSpan={6}>
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{name}</span>{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {rows.length} 项
                  </span>
                  <span className="ml-1 h-px flex-1 bg-border" />
                </div>
              </TableHead>
            </TableRow>
            {rows.map(renderRow)}
          </TableBody>
        ))}
      </Table>
    );
  }

  function renderSystemExtensions(items: AiChatTool[]) {
    return (
      <ul
        className="ai-chat-catalog is-grid auto-rows-fr"
        aria-label="系统扩展"
      >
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
              title={<h3>{label}</h3>}
              toggle={toggle(tool)}
            >
              <p id={`${headingId}-${name}`}>
                {toolDetails[name]?.summary ?? description}
              </p>
              {tool.extension.name === "compact_context" && (
                <p className="mt-2 break-all">
                  {compression
                    ? compression.providerId + " · " + compression.model
                    : inheritLabel}{" "}
                  · 系统管理
                </p>
              )}
              {tool.extension.name === "generate_title" && (
                <p className="mt-2 break-all">
                  {tool.binding
                    ? tool.binding.providerId + " · " + tool.binding.model
                    : inheritLabel}{" "}
                  ·{" "}
                  {tool.extension.prompt === tool.extension.defaultPrompt
                    ? "默认提示词"
                    : "自定义提示词"}
                </p>
              )}
            </ChatCatalogCard>
          );
        })}
        <DiaryExtensions entries={diaries} config={config} />
      </ul>
    );
  }

  return (
    <section aria-labelledby={headingId}>
      <header
        className={section === "tools" ? "sr-only" : "ai-chat-catalog-heading"}
      >
        <h1 id={headingId}>{title}</h1>
        <p>
          {section === "tools" && items
            ? `已启用 ${items.filter(({ mode }) => mode !== "off").length} 项，共 ${items.length} 项 · 下条消息生效`
            : intro}
        </p>
        {!detail && savingMessage}
      </header>
      {!detail && errorMessage}
      {!tools && !loadError && <PageLoading>正在加载{category}…</PageLoading>}
      {matches && !matches.length && !diaries.length && !showUserExtensions && (
        <ChatCatalogNoResults />
      )}
      {section === "tools" &&
        active &&
        renderTable(active.entries, active.label)}
      {showUserExtensions && (
        <div className="ai-chat-catalog-group">
          <h2>用户扩展</h2>
          <ul
            className="ai-chat-catalog is-grid auto-rows-fr"
            aria-label="用户扩展"
          >
            {userMatches.reminder && (
              <FeishuReminderExtension
                {...reminders}
                onUnauthorized={onUnauthorized}
              />
            )}
            {userMatches.advice && (
              <QuitAdviceExtension
                config={config}
                onOpenDefaults={onOpenDefaults}
                onUnauthorized={onUnauthorized}
              />
            )}
            <MascotExtensions
              matches={userMatches}
              config={config}
              onOpenDiary={onOpenDiary}
            />
          </ul>
        </div>
      )}
      {section === "extensions" && (!!matches?.length || !!diaries.length) && (
        <div className="ai-chat-catalog-group">
          <h2>系统扩展</h2>
          {renderSystemExtensions(matches ?? [])}
        </div>
      )}
      {detail && (
        <ToolDetails
          activeModel={activeModel}
          tool={detail}
          status={status(detail)}
          toggle={!detail.extension && !detail.fixed && toggle(detail)}
          save={save}
          saving={saving}
          initialEditing={detailEdit}
          onClose={() => {
            setDetailName(undefined);
            setDetailEdit(false);
          }}
        >
          {detail.extension?.name === "generate_title" && (
            <FieldGroup className="flex-1">
              <ModelSelectField
                label="执行模型"
                inheritLabel={inheritLabel}
                providers={config.available}
                value={detail.binding}
                disabled={saving || detail.mode === "off"}
                onChange={(next) =>
                  void save({
                    name: "generate_title",
                    ...(next ?? { providerId: "", model: "" }),
                  })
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
