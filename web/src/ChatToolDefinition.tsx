import { boardToolParameters } from "../../shared/boardToolParameters";
import { boardTools, type BoardToolName } from "../../shared/boardTools";
import {
  createPlanParameters,
  fileToolParameters,
  historyParameters,
  noParameters,
  rescheduleParameters,
} from "../../shared/chatToolParameters";

type Parameter = {
  type: string;
  enum?: readonly (string | number)[];
  items?: Parameter;
  properties?: Record<string, Parameter>;
  required?: readonly string[];
};

const parameters = {
  ...boardToolParameters,
  ...fileToolParameters,
  read_plans: noParameters,
  read_quit_summary: noParameters,
  create_plan: createPlanParameters,
  propose_reschedule: rescheduleParameters,
  read_history: historyParameters(["memory", "plans", "diary"]),
};

type ToolName = keyof typeof parameters;

export function isBuiltInTool(name: string): name is ToolName {
  return Object.hasOwn(parameters, name);
}

function isBoardTool(name: ToolName): name is BoardToolName {
  return Object.hasOwn(boardTools, name);
}

const notes: Partial<Record<ToolName, string>> = {
  create_plan: "日期用 YYYY-MM-DD，提醒时间用 HH:mm，提前量为 0–120 分钟。",
  read_history:
    "memory 查多云日记。plans 需开启「查看近期计划」，diary 需授权个人日记。offset 从 0 开始。",
  propose_reschedule:
    "moves 包含 1–6 项，每项填写计划编号和新日期（YYYY-MM-DD）。",
  update_plan: "title 和 notes 至少填一项。",
  set_plan_deadline: "deadline 和 remainingDays 二选一，剩余天数含今天。",
  set_plan_reminder: "reminderTime 用 HH:mm，传空字符串可取消提醒。",
  set_recurring_cutoff: "cutoffTime 用北京时间 HH:mm。",
  move_plan: "date 用 YYYY-MM-DD，省略时从今天开始。",
  create_plan_tag: "color 用十六进制颜色，如 #30946b。",
  show_plan_board: "focus 和 completed 至少填一项。",
  ls: "offset 从 1 开始，limit 默认 10，最多 20。",
  grep: "path 是附件标识，pattern 是纯文本关键词。",
  read: "path 是附件标识。行号、列号和页码均从 1 开始。",
};

const boardResults = {
  read: [
    "JSON 文本",
    "今日进度、各格数量和匹配的计划。有下一页时附 nextPage。也可单独返回标签列表或今日语录。",
  ],
  task: ["文本", "提示已生成待确认卡片。确认后才会修改计划。"],
  cutoff: ["文本", "提示已生成待确认卡片。确认后才会更改每日任务过期时间。"],
  tag: [
    "JSON 文本",
    "标签编号 id、名称 name 和保存状态 status。已有同名标签时返回原编号。",
  ],
  view: ["文本", "提示当前页面会在回复成功后执行操作。"],
};

const results = {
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
} satisfies Record<Exclude<ToolName, BoardToolName>, [string, string]>;

function parameterType(schema: Parameter, indent = ""): string {
  if (schema.enum)
    return schema.enum.map((value) => JSON.stringify(value)).join(" | ");
  if (schema.items) return parameterType(schema.items, indent) + "[]";
  const { properties, required = [] } = schema;
  if (!properties) return schema.type;
  const optional = Object.keys(properties).filter(
    (key) => !required.includes(key),
  );
  const inner = indent + "  ";
  const fields = [...required, ...optional].map((key) => {
    const mark = required.includes(key) ? "" : "?";
    return inner + key + mark + ": " + parameterType(properties[key], inner);
  });
  return "{\n" + fields.join(",\n") + "\n" + indent + "}";
}

export default function ChatToolDefinition({ name }: { name: ToolName }) {
  const schema: Parameter = parameters[name];
  const count = Object.keys(parameters[name].properties).length;
  const input = count ? parameterType(schema) : "";
  const [output, result] = isBoardTool(name)
    ? boardResults[boardTools[name].access]
    : results[name];
  const hint = !count
    ? "无需传参，调用时传入 {}。"
    : (schema.required?.length ?? 0) < count
      ? "带 ? 的参数可选。"
      : "全部必填。";
  return (
    <div className="grid min-w-0 gap-3 rounded-lg bg-muted p-3 text-sm leading-relaxed wrap-anywhere">
      <pre className="text-[13px] leading-5 whitespace-pre-wrap">
        <code>
          <span className="font-semibold text-primary">{name}</span>({input}) →{" "}
          {output}
        </code>
      </pre>
      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 border-t border-border pt-2.5">
        <dt className="font-medium">参数</dt>
        <dd className="text-muted-foreground">
          {hint}
          {notes[name]}
        </dd>
        <dt className="font-medium">返回值</dt>
        <dd className="text-muted-foreground">{result}</dd>
      </dl>
    </div>
  );
}
