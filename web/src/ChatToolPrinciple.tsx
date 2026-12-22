import type { ComponentProps } from "react";
import { Step } from "./ChatPrinciple";
import { boardCatalog } from "./boardToolCatalog";

type Explanation = Pick<ComponentProps<typeof Step>, "step" | "guide"> & {
  text: string;
};

type ToolGuide = {
  entry: Explanation;
  args: Record<string, unknown>;
  note: string;
  result: Explanation & { title: string; example?: string };
};

const query: Explanation = {
  step: "queryTools",
  guide:
    "看 includeContext 和 on_demand 怎样筛选工具。prepareBuiltInTools 把读取操作放在 execute 里。",
  text: "开启工具并允许本轮结合个人记录后，四格计划会向模型提供查询工具的名称、用途和参数格式。只有模型请求调用时，程序才通过这个工具读取记录。",
};

const attachment: Explanation = {
  step: "attachmentTools",
  guide:
    "看 prepareFileTools 如何检查开关、本轮上传的文件和当前会话的历史附件，再按工具名取出参数定义。",
  text: "开启工具后，本轮有新附件或当前会话有历史附件时，四格计划才提供它。附件用会话内的标识 path 定位，工具只能访问这段对话里的文件。",
};

export const toolGuides: Record<string, ToolGuide> = {
  ...Object.fromEntries(boardCatalog.map(({ name, guide }) => [name, guide])),
  read_plans: {
    entry: query,
    args: {},
    note: "空对象 {} 表示无需传参。程序按北京时间确定今天，模型不能通过这个工具指定日期或扩大查询范围。",
    result: {
      step: "recentPlans",
      title: "选取哪六条？",
      guide:
        "从 recentPlans.read 找到 readPlans。看 taskOrder、taskPlacement 和 slice(0, 6) 分别如何排序、分栏和截取。",
      text: "程序先补齐持久计划，再按看板分栏。先取今天，再取三天，合计最多 6 条。每栏内未完成的排在前面，再按星级从高到低排列。模型会收到标题和完成状态。",
      example:
        "假设今天有 5 条，三天栏有 4 条。模型会看到今天的全部 5 条和三天栏的第 1 条。即使只问未完成的任务，已完成的也可能占用名额。",
    },
  },
  create_plan: {
    entry: {
      step: "createPlanTool",
      guide:
        "看 allowCreate 和 onCreatePlan 如何限制入口，再看 createPlanTool 中的 description 和 required。",
      text: "创建计划默认关闭。开启后，用户在普通聊天或多云中明确要求添加计划时，模型可以提出创建请求。普通聊天还需允许结合个人记录。定时任务无法使用它。",
    },
    args: {
      title: "去银行办卡",
      date: "2027-03-09",
      bucket: "today",
      importance: 4,
      reminderTime: "15:00",
    },
    note: "假设今天是 2027 年 3 月 8 日。date 指定明天，bucket 的 today 表示单日计划。提醒默认跟随开始日期。",
    result: {
      step: "savePlan",
      title: "何时写入看板？",
      guide:
        "看 created 如何拦截重复创建。onCreate 暂存任务，insertTask 和 saveMessages 进入同一次 db.batch。",
      text: "程序校验日期和提醒时间，每轮最多成功创建一项。计划随本轮回复一起保存，无需再确认。若模型调用失败或在保存前停止生成，这项计划不会写入看板。",
    },
  },
  propose_reschedule: {
    entry: {
      step: "historyTools",
      guide:
        "在 chatExtensions 中检查 plans、propose 和 read_history 三个开关，以及会话类型和输入预算。",
      text: "在允许查询记录的多云对话中，需要同时开启「查看近期计划」「历史检索」和「计划改期草案」。扣除图片后的输入预算至少要有 2,400 Token。模型先通过历史检索找到计划编号。",
    },
    args: {
      moves: [
        { id: "plan-a", date: "2027-03-09" },
        { id: "plan-b", date: "2027-03-09" },
      ],
    },
    note: "假设今天是 2027 年 3 月 8 日。每个编号搭配一个新日期，一次可以提交 1–6 项不同的计划。",
    result: {
      step: "rescheduleDraft",
      title: "谁确认改期？",
      guide:
        "看 movable 如何排除不允许改期的任务，onDraft 如何记录版本，以及确认时如何用 version 校验整批计划。",
      text: "工具先生成待确认卡片，只接受未完成、未删除、未搁置的普通计划。你点确认后，程序才会改成指定日期的单日计划，并同步移动提醒。如果任一项有变化，整批都不会改动。",
    },
  },
  read_quit_summary: {
    entry: query,
    args: {},
    note: "无需传参。四格计划用当前时间、戒烟档案和已记录的诱发场景计算摘要。",
    result: {
      step: "quitProgress",
      title: "怎样估算进度？",
      guide:
        "对照 hours、avoided 和 saved 的计算，再看 slice(0, 3) 如何截取高频场景。",
      text: "程序用本轮无烟小时数除以 24，再乘以原本每天抽的支数。按每包支数和单价折算节省金额。另按记录次数列出最多三个常见诱发场景。",
      example:
        "例如无烟 48 小时，原来每天 10 支，每包 20 支、30 元。工具会估算少抽 20 支，节省 30 元。",
    },
  },
  read_history: {
    entry: {
      step: "historyTools",
      guide:
        "看 historyTool 如何根据 plans 和个人日记授权生成 sources，再看输入预算如何决定每页条数。",
      text: "用户在多云中提问时，本轮需允许查询记录，扣除图片后的输入预算至少为 2,400 Token。开启后可查多云日记。查计划还需开启「查看近期计划」，查个人日记需单独授权。",
    },
    args: {
      source: "memory",
      start: "2027-02-01",
      end: "2027-02-28",
      keyword: "搬家",
      alternatives: ["搬迁"],
    },
    note: "假设现在是 2027 年 3 月。模型先查上月的多云日记，找到日期后可另用 source 为 plans 的请求查询对应计划。",
    result: {
      step: "searchHistory",
      title: "怎样找到片段？",
      guide:
        "看 sources、query 和 terms 如何限制来源并匹配关键词。nextPage 用于翻页，nextOffset 用于续读同一条记录。",
      text: "程序按日期筛选，再匹配关键词或最多 3 个补充说法。结果从新到旧排列，每页 1–4 条，每条摘取最多 360 个字符。模型可以继续翻页，或从指定字符位置续读。",
    },
  },
  ls: {
    entry: attachment,
    args: { offset: 1, limit: 10 },
    note: "从第 1 个附件开始，最多列出 10 个。省略参数时也会用这两个默认值。",
    result: {
      step: "listFiles",
      title: "清单里有什么？",
      guide:
        "看 fileInfo 保留哪些字段，再看 pending 和 listAttachments 怎样合并，以及 nextOffset 如何指向下一页。",
      text: "先列本轮附件，再按消息从新到旧补上历史附件。一次最多列出 20 个，返回标识、文件名、字符数、行数和图片页数。模型可拿标识继续搜索或读取正文。",
    },
  },
  grep: {
    entry: attachment,
    args: { path: "file-a", pattern: "预算" },
    note: "file-a 代表从附件清单取得的文件标识。模型把要查的纯文本填入 pattern。",
    result: {
      step: "searchFiles",
      title: "如何定位原文？",
      guide:
        "看 grepLines 如何用 toLowerCase 和 indexOf 查找关键词，再按行号截取附近的文字。",
      text: "程序逐行搜索提取出的文字，不区分英文大小写。默认最多返回 20 条命中行及附近片段。结果过长时会提示下次从哪行继续。图片需要用「读取附件」查看。",
      example:
        "若第 12 行写着「差旅预算 300 元」，模型会收到行号 12 和这段文字，可以再用 read 读取上下文。",
    },
  },
  read: {
    entry: attachment,
    args: { path: "file-a", page: 2 },
    note: "示例中的 file-a 代表一份 PDF。page 从 1 开始，指定 2 就请求第 2 页的图片。省略 page 时读取已提取的文字。",
    result: {
      step: "readFile",
      title: "怎样读到内容？",
      guide:
        "看 matchFile 如何限制会话，imageInput 如何决定能否看图，再看 tableLines 和 readLines 如何处理表格与长文本。",
      text: "查看历史图片或 PDF 页面需要视觉模型。程序取出指定图片交给模型。文字可按行读取，过长时会给出续读位置。表格还可以用 sheet 和 range 指定工作表和区域。",
    },
  },
};

export default function ChatToolPrinciple({
  name,
  question,
  guide: { entry, args, note, result },
}: {
  name: string;
  question: string;
  guide: ToolGuide;
}) {
  return (
    <>
      <Step step={entry.step} title="1. 何时提供工具？" guide={entry.guide}>
        <p>{entry.text}</p>
      </Step>
      <Step
        step="toolDispatch"
        title="2. 模型怎样调用？"
        guide="看四格计划如何计算工具声明占用的输入空间。DSH 调度工具，Pi 的 runToolCall 按名称查找工具，用 validateToolArguments 校验参数并调用 execute。DSH 按顺序记录结果。"
      >
        <p>
          输入空间足够时，模型会看到工具声明。它根据提问决定是否调用，并给出工具名和参数。四格计划通过
          DSH 执行工具，把结果交回模型生成回答。
        </p>
        <div className="grid gap-2 rounded-lg bg-muted p-3">
          <p>示例提问「{question}」</p>
          <pre className="text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
            {JSON.stringify({ name, arguments: args }, null, 2)}
          </pre>
        </div>
        <p className="text-muted-foreground">{note}</p>
      </Step>
      <Step
        step={result.step}
        title={"3. " + result.title}
        guide={result.guide}
      >
        <p>{result.text}</p>
        {result.example && (
          <p className="text-muted-foreground">{result.example}</p>
        )}
      </Step>
    </>
  );
}
