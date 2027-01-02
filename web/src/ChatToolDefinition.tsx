import { useEffect, useId, useState } from "react";
import { Check, Copy, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { AiChatTool, AiChatToolPatch } from "../../shared/contracts";
import { errorFields, logger } from "../../shared/logger.ts";
import { boardTools } from "../../shared/boardTools";
import {
  TOOL_DESCRIPTION_LIMIT,
  TOOL_LABEL_LIMIT,
  validateToolDescription,
  validateToolLabel,
  validateToolParameters,
} from "../../shared/toolDefinition";

type ToolDefinition = Pick<
  AiChatTool,
  | "name"
  | "label"
  | "description"
  | "parameters"
  | "customized"
  | "defaultLabel"
  | "defaultDescription"
  | "defaultParameters"
>;

const notes: Record<string, string> = {
  create_plan: "日期用 YYYY-MM-DD，提醒时间用 HH:mm，提前量为 0–120 分钟。",
  read_history:
    "memory 查多云日记。plans 需开启「查看近期计划」，diary 需授权个人日记。offset 从 0 开始。",
  propose_reschedule:
    "moves 包含 1–6 项，每项填写计划编号和新日期（YYYY-MM-DD）。",
  update_plan:
    "id 来自本轮 read_plan_board；省略的字段保持原值，空备注表示清空。星级取 1–5；换格或改日期时清除旧的自定义截止日，只提供 date 时保持当前计划格。deadline 和 remainingDays 二选一，剩余天数含今天。提供 reminderTime 才能修改提醒，传空字符串可取消，提前量为 0–120 分钟；设置标签需同时提供 tagIds 和 mode，replace 配空数组可清空。",
  set_plan_state: "state 为 shelved 时搁置，trashed 时移入回收站。",
  set_recurring_cutoff: "cutoffTime 用北京时间 HH:mm。",
  create_plan_tag: "color 用十六进制颜色，如 #30946b。",
  ls: "offset 从 1 开始，limit 默认 10，最多 20。",
  grep: "path 是附件标识，pattern 是纯文本关键词。",
  read: "path 是附件标识。行号、列号和页码均从 1 开始。",
};

const boardResults: Record<string, [string, string]> = {
  read: [
    "JSON 文本",
    "今日进度、各格数量、今日重点和匹配的计划；按 id 查看时含完整备注、标签和提醒。有下一页时附 nextPage。也可单独返回标签列表或今日语录。",
  ],
  task: ["文本", "提示已生成待确认卡片。确认后才会修改计划。"],
  cutoff: ["文本", "提示已生成待确认卡片。确认后才会更改每日任务过期时间。"],
  tag: [
    "JSON 文本",
    "标签编号 id、名称 name 和保存状态 status。已有同名标签时返回原编号。",
  ],
};

const results: Record<string, [string, string]> = {
  read_plans: [
    "文本",
    "每行列出所属栏、完成状态和计划标题。没有任务时返回「暂无相关任务」。",
  ],
  read_quit_summary: [
    "文本",
    "无烟时长、估算少抽支数、节省金额和常见诱发场景。没有记录时返回「暂无相关记录」。",
  ],
  create_plan: [
    "文本",
    "校验通过提示及计划的标题、日期、截止日、星级、提醒和所在栏。计划随回复保存。",
  ],
  propose_reschedule: ["文本", "提示已生成待确认的改期卡片。确认后才会改期。"],
  read_history: [
    "JSON 文本",
    "来源 source、记录片段 records 和可选的下一页 nextPage。长记录可用 nextOffset 续读。",
  ],
  ls: [
    "JSON 文本",
    "附件清单 files，含标识、文件名、行数、大小和图片页数。有下一页时附 nextOffset。",
  ],
  grep: [
    "文本",
    "匹配行号和附近片段，内容过长时附续搜位置。没有命中时返回「未找到匹配行」。",
  ],
  read: [
    "文本或图文",
    "带行号的正文或表格内容，过长时附续读位置。读取图片或指定 PDF 页时返回文件说明和图片。",
  ],
  skill: [
    "文本",
    "带 skill_content 包装的技能说明，或指定参考文件的片段；长文会返回续读偏移。",
  ],
  run_skill: [
    "文本或图文",
    "沙盒执行日志、错误信息，以及交付和中间文件的说明；视觉模型可返回缩略图。",
  ],
};

function resultFor(name: string) {
  const board = (boardTools as Record<string, { access: string }>)[name];
  if (board) return boardResults[board.access];
  return results[name];
}

function parameterSummary(parameters: Record<string, unknown>) {
  const properties = parameters.properties;
  const count =
    properties && typeof properties === "object" && !Array.isArray(properties)
      ? Object.keys(properties).length
      : 0;
  const required = Array.isArray(parameters.required)
    ? parameters.required.length
    : 0;
  if (!count) return "无需传参，调用时传入 {}。";
  return required < count ? "未列入 required 的参数可选。" : "全部参数必填。";
}

function parseDraftParameters(text: string) {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

export function hasToolDefinition(tool: Pick<AiChatTool, "parameters">) {
  return tool.parameters !== undefined && tool.parameters !== null;
}

export default function ChatToolDefinition({
  tool,
  save,
  saving = false,
  editing = false,
  onEditingChange,
}: {
  tool: ToolDefinition;
  save?: (patch: AiChatToolPatch) => Promise<boolean>;
  saving?: boolean;
  editing?: boolean;
  onEditingChange?: (editing: boolean) => void;
}) {
  const id = useId();
  const [copied, setCopied] = useState(false);
  const [draftLabel, setDraftLabel] = useState(tool.label);
  const [draftDescription, setDraftDescription] = useState(tool.description);
  const [draftParameters, setDraftParameters] = useState(() =>
    JSON.stringify(tool.parameters ?? {}, null, 2),
  );
  const [error, setError] = useState("");
  const {
    name,
    label,
    description,
    parameters,
    customized,
    defaultLabel,
    defaultDescription,
    defaultParameters,
  } = tool;
  useEffect(() => {
    if (editing) return;
    setDraftLabel(label);
    setDraftDescription(description);
    setDraftParameters(JSON.stringify(parameters ?? {}, null, 2));
    setError("");
  }, [editing, label, description, parameters]);
  if (!parameters) return null;
  const definition = JSON.stringify({ name, description, parameters }, null, 2);
  const defaults = {
    label: defaultLabel ?? label,
    description: defaultDescription ?? description,
    parameters: defaultParameters ?? parameters,
  };
  const defaultsParameters = JSON.stringify(defaults.parameters, null, 2);
  const shownParameters =
    (editing && parseDraftParameters(draftParameters)) || parameters;
  const hint = parameterSummary(shownParameters);
  const result = resultFor(name);
  const isDefaultDraft =
    draftLabel.trim() === defaults.label &&
    draftDescription.trim() === defaults.description &&
    draftParameters === defaultsParameters;
  function copy() {
    const clipboard = navigator.clipboard;
    if (!clipboard?.writeText) {
      logger.warn({
        event: "clipboard.copy_failed",
        reason: "unsupported",
        ...errorFields(new Error("浏览器不支持写入剪贴板")),
      });
      return;
    }
    void clipboard.writeText(definition).then(
      () => {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1500);
      },
      (error) => {
        logger.warn({
          event: "clipboard.copy_failed",
          ...errorFields(error, [definition]),
        });
      },
    );
  }
  function cancelEdit() {
    setDraftLabel(label);
    setDraftDescription(description);
    setDraftParameters(JSON.stringify(parameters, null, 2));
    setError("");
    onEditingChange?.(false);
  }
  function restoreDefaults() {
    setDraftLabel(defaults.label);
    setDraftDescription(defaults.description);
    setDraftParameters(defaultsParameters);
    setError("");
  }
  async function submit() {
    if (!save || saving) return;
    const nextLabel = validateToolLabel(draftLabel);
    if (!nextLabel.ok) return setError(nextLabel.error);
    const nextDescription = validateToolDescription(draftDescription);
    if (!nextDescription.ok) return setError(nextDescription.error);
    let parsed: unknown;
    try {
      parsed = JSON.parse(draftParameters);
    } catch {
      return setError("参数定义 JSON 格式不正确，请检查括号、引号和逗号");
    }
    const nextParameters = validateToolParameters(parsed);
    if (!nextParameters.ok) return setError(nextParameters.error);
    setError("");
    if (
      await save({
        name,
        label: nextLabel.label,
        description: nextDescription.description,
        parameters: nextParameters.parameters,
      })
    ) {
      setDraftLabel(nextLabel.label);
      setDraftDescription(nextDescription.description);
      setDraftParameters(JSON.stringify(nextParameters.parameters, null, 2));
      onEditingChange?.(false);
    }
  }
  return (
    <div className="grid min-w-0 gap-3 rounded-lg bg-muted p-3 text-sm leading-relaxed">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs text-muted-foreground">
          {editing
            ? "编辑工具"
            : customized
              ? "自定义工具定义"
              : "标准工具定义（JSON Schema）"}
        </span>
        {!editing && (
          <div className="-my-1 flex shrink-0 items-center gap-0.5">
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className="shrink-0"
              aria-label="复制函数定义"
              title={copied ? "已复制" : "复制 JSON"}
              onClick={copy}
            >
              {copied ? <Check /> : <Copy />}
            </Button>
          </div>
        )}
      </div>
      {editing ? (
        <>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-label`} className="text-xs font-medium">
              显示名称
            </label>
            <Input
              id={`${id}-label`}
              data-autofocus
              maxLength={TOOL_LABEL_LIMIT}
              value={draftLabel}
              disabled={saving}
              aria-invalid={!!error}
              aria-describedby={`${id}-label-help`}
              onChange={(event) => {
                setDraftLabel(event.target.value);
                setError("");
              }}
            />
            <p
              id={`${id}-label-help`}
              className="text-xs leading-relaxed text-muted-foreground"
            >
              仅用于列表和详情展示，不会发给模型。英文函数名固定为{" "}
              <code>{name}</code>，不能修改。
            </p>
          </div>
          <div className="grid gap-1.5">
            <label
              htmlFor={`${id}-description`}
              className="text-xs font-medium"
            >
              说明
            </label>
            <Textarea
              id={`${id}-description`}
              rows={3}
              maxLength={TOOL_DESCRIPTION_LIMIT}
              className="resize-y field-sizing-fixed"
              value={draftDescription}
              readOnly={saving}
              aria-describedby={`${id}-description-help`}
              onChange={(event) => {
                setDraftDescription(event.target.value);
                setError("");
              }}
            />
            <p
              id={`${id}-description-help`}
              className="text-xs leading-relaxed text-muted-foreground"
            >
              发给模型的函数说明，和英文函数名一起决定模型是否调用。
            </p>
          </div>
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-parameters`} className="text-xs font-medium">
              参数定义 JSON
            </label>
            <Textarea
              id={`${id}-parameters`}
              rows={10}
              className="min-h-48 resize-y field-sizing-fixed font-mono text-[13px] leading-5"
              value={draftParameters}
              readOnly={saving}
              spellCheck={false}
              autoCapitalize="off"
              autoComplete="off"
              aria-invalid={!!error}
              aria-describedby={error ? `${id}-error` : `${id}-help`}
              onChange={(event) => {
                setDraftParameters(event.target.value);
                setError("");
              }}
            />
          </div>
          <p
            id={`${id}-help`}
            className="text-xs leading-relaxed text-muted-foreground"
          >
            JSON Schema 对象，type 必须为
            object。保存后从下一条消息起生效，模型会收到新的说明和参数；工具的执行逻辑不变。
          </p>
          {error && (
            <p
              id={`${id}-error`}
              role="alert"
              className="text-sm text-destructive"
            >
              {error}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving || isDefaultDraft}
              onClick={restoreDefaults}
            >
              <RotateCcw data-icon="inline-start" aria-hidden="true" />
              恢复默认
            </Button>
            <span className="flex-1" />
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={saving}
              onClick={cancelEdit}
            >
              取消
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={saving}
              onClick={() => void submit()}
            >
              {saving ? "正在保存…" : "保存修改"}
            </Button>
          </div>
        </>
      ) : (
        <pre className="overflow-x-auto text-[13px] leading-5 wrap-anywhere whitespace-pre-wrap">
          <code>{definition}</code>
        </pre>
      )}
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border-t border-border pt-2.5">
        <dt className="font-medium">参数</dt>
        <dd className="text-muted-foreground">
          {hint}
          {notes[name]}
        </dd>
        {result && (
          <>
            <dt className="font-medium">返回值</dt>
            <dd className="text-muted-foreground">
              {result[0]}：{result[1]}
            </dd>
          </>
        )}
      </dl>
    </div>
  );
}
