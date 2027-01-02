import { summaryTemplates } from "../../shared/summaryTemplates";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { compactionPlan, modelWindow } from "../../shared/chatWindow.mts";
import type {
  AiChatTool,
  ChatCompactionSettings,
} from "../../shared/contracts";
import type { ActiveChatModel } from "./aiChatModels";
import { Step } from "./ChatPrinciple";
import { ReplyContent } from "./ChatToolSummary";

export default function ChatExtensionPrinciple({
  activeModel,
  extension,
  details,
}: {
  activeModel: ActiveChatModel;
  extension: NonNullable<AiChatTool["extension"]>;
  details: { condition: string; example: string };
}) {
  if (extension.name === "generate_title")
    return (
      <TitleSteps
        prompt={extension.prompt}
        condition={details.condition}
        question={details.example}
      />
    );
  if (extension.name === "compact_context")
    return (
      <CompactionSteps
        activeModel={activeModel}
        defaults={extension.defaults}
      />
    );
  if (extension.name === "tool_summary") return <ToolSummarySteps />;
  return <WatchdogSteps stopCondition={details.example} />;
}

function ToolSummarySteps() {
  const first = "我先查一下附件。";
  const second = "找到了两份文档，我再搜一下交付日期。";
  return (
    <>
      <Step
        step="toolSummaryEvents"
        title="1. 谁在报告进度？"
        guide="采集器从 DSH 会话收到工具开始与结束事件，从工具执行回调收到进度更新。publish 把同一条记录的新状态发给网页。"
      >
        <p>
          「我先查一下附件」是模型写的正文。「读取附件 2
          次」由程序根据工具执行事件生成。工具结果会交回模型，模型可以接着回答，也可以继续用工具。
        </p>
      </Step>
      <Step
        step="toolSummaryRecords"
        title="2. 如何避免重复计数？"
        guide="replace 按记录 id 更新同一行。replyToolCalls 只提取工具记录，忽略公开思考、生成标题和压缩历史等步骤。"
      >
        <p>
          一次 <code>read</code>{" "}
          从开始到结束只算一次。成功后「执行中」消失。下一次调用会有新的记录
          ID。失败和中断也计入调用次数，界面会单独标明状态。
        </p>
      </Step>
      <Step
        step="toolSummaryGroups"
        title="3. 如何分组和命名？"
        guide="replyOffset 表示调用前已有多少正文。groupToolCalls 按位置分组，按每段思考之前的工具数插入思考过程。toolAction 取调用记录里的工具显示名和图标，summary 来自调用参数，summarize 在每组里按显示名计数。"
      >
        <p>
          试着展开下面两行。连续两次 <code>read</code>{" "}
          合在一起。助手又说了一句话，之后的 <code>grep</code> 就另起一组。
        </p>
        <div className="mt-2 flex min-w-0 flex-col gap-2 rounded-lg bg-muted p-3">
          <span className="text-xs text-muted-foreground">
            示例 · 不会读取真实附件
          </span>
          <ReplyContent
            text={first + second}
            streaming={false}
            calls={[
              {
                id: "a",
                toolName: "read",
                label: "读取附件",
                summary: "会议纪要.pdf",
                state: "complete",
                replyOffset: first.length,
              },
              {
                id: "b",
                toolName: "read",
                label: "读取附件",
                summary: "会议纪要.pdf",
                state: "complete",
                replyOffset: first.length,
              },
              {
                id: "c",
                toolName: "grep",
                label: "搜索附件",
                summary: "交付日期",
                state: "complete",
                replyOffset: first.length + second.length,
              },
            ]}
          />
        </div>
      </Step>
      <Step
        step="toolSummaryHistory"
        title="4. 重开聊天会重跑吗？"
        guide="getAiChatSession 按回复 ID 查找已保存的轨迹，提取公开思考和工具摘要，按原顺序还原每个步骤。"
      >
        <p>
          不会。网页用已保存的记录还原摘要。调用参数和结果可在对应对话的「轨迹」里核对。复制、朗读和下一轮对话都只使用原来的回复正文。
        </p>
      </Step>
    </>
  );
}

function TitleSteps({
  prompt,
  condition,
  question,
}: {
  prompt: string;
  condition: string;
  question: string;
}) {
  return (
    <>
      <Step
        step="titleTrigger"
        title="1. 何时生成标题？"
        guide="在 sendAiChatMessage 里，程序从 titleTool 读取开关和配置。调用 generateChatTitle 时，程序依次传入标题提示词、首轮提问 content 和最终回答 reply.text。"
      >
        <p>{condition}</p>
        <p className="text-muted-foreground">
          生成标题会单独请求模型，额外消耗 Token。
        </p>
      </Step>
      <Step
        step="titleRequest"
        title="2. 模型会收到什么？"
        guide="在 generateChatTitle 里，instruction 是标题提示词，question 和 answer 是首轮问答。程序优先使用单独设置的标题模型，其次使用全局默认模型。两者都未设置时使用本轮聊天模型。requestChatText 调用 DSH 的 ctx.llm.stream 生成标题。"
      >
        <p>
          程序把你的提问 <code>content</code> 和最终回答 <code>reply.text</code>{" "}
          分别填入 <code>question</code> 和 <code>answer</code>，用{" "}
          <code>JSON.stringify</code> 合成一条 <code>user</code> 消息。另一条{" "}
          <code>system</code> 消息告诉模型怎么写标题。
        </p>
        <dl className="grid gap-2 rounded-lg bg-muted p-3">
          <dt className="text-xs text-muted-foreground">
            <code>system</code> · 已保存的提示词
          </dt>
          <dd className="max-h-32 overflow-y-auto wrap-anywhere whitespace-pre-wrap">
            {prompt}
          </dd>
          <dt className="text-xs text-muted-foreground">
            <code>user</code> · 示例问答
          </dt>
          <dd>
            <pre className="text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
              {JSON.stringify(
                { question, answer: "第一天逛西湖，第二天去灵隐寺。" },
                null,
                2,
              )}
            </pre>
          </dd>
        </dl>
        <p className="text-muted-foreground">
          回答中引用的内容会一并发送。原聊天的系统提示词、附件、思考过程和工具结果不会另发。
        </p>
      </Step>
      <Step
        step="titleResult"
        title="3. 最终保存哪个标题？"
        guide="slice(0, 24) 限制标题长度。出错时 catch 只返回用量信息，调用方拿不到 generated.title，就会用 firstSentence。"
      >
        <p>
          生成成功时，标题可能是<strong>「杭州周末两日游攻略」</strong>
          。程序取第一行，去掉标题前缀、引号和句末标点，最多保留 24
          个字，随首轮消息一起保存。续聊不会改写标题。
        </p>
        <p>
          如果功能关闭、输入超限、请求失败、8
          秒超时或结果为空，程序就用提问的首句<strong>「你好」</strong>
          作为标题，正常保存聊天回复。
        </p>
      </Step>
      <p className="text-xs text-muted-foreground">
        在聊天的「轨迹」中搜索
        generate_title，可以对照实际发送的内容和生成结果。
      </p>
    </>
  );
}

type WindowProps = {
  activeModel: ActiveChatModel;
  defaults: ChatCompactionSettings;
};

const tokens = new Intl.NumberFormat("zh-CN").format;

export function CompactionWindow({ activeModel, defaults }: WindowProps) {
  const { spec, providerName, selectedLabel } = activeModel;
  const { contextWindow, catalogWindow, inputTokenLimit } = modelWindow(spec);
  const plan = compactionPlan(spec, defaults);
  const custom = spec?.compactionThreshold;
  return (
    <div className="grid gap-2 rounded-lg bg-muted p-3 text-sm leading-relaxed tabular-nums">
      <p className="font-medium wrap-anywhere">
        {selectedLabel
          ? [providerName, selectedLabel].filter(Boolean).join(" · ")
          : "未选择聊天模型"}
      </p>
      {contextWindow && (
        <p className="text-muted-foreground">
          上下文窗口 {tokens(contextWindow)} Token（
          {catalogWindow ? "目录参考值" : "已保存"}）
        </p>
      )}
      {inputTokenLimit && (
        <p className="text-muted-foreground">
          最大输入 {tokens(inputTokenLimit)} Token
        </p>
      )}
      {plan ? (
        <>
          <p>
            {custom !== undefined && custom > plan.threshold && (
              <>自定义阈值为 {tokens(custom)} Token，扣除预留量后，</>
            )}
            {custom === plan.threshold ? "自定义压缩阈值为 " : "压缩阈值为 "}
            {custom !== plan.threshold && plan.limit !== undefined && (
              <>
                {tokens(plan.limit)} − {tokens(plan.settings.reserveTokens)}{" "}
                ={" "}
              </>
            )}
            <strong>{tokens(plan.threshold)}</strong> Token
          </p>
          <p>
            超过阈值才会提前压缩，近期原文保留目标约为{" "}
            {tokens(plan.settings.keepRecentTokens)} Token。
          </p>
        </>
      ) : (
        <p>
          窗口和最大输入均未知，暂不按用量提前压缩。模型报告超限时，仍会尝试应急压缩。
        </p>
      )}
    </div>
  );
}

function SummaryTemplates() {
  return (
    <Tabs defaultValue="initial" className="my-2 min-w-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h4 className="font-semibold">结构化摘要模板</h4>
        <TabsList aria-label="结构化摘要模板">
          {summaryTemplates.map(({ id, label }) => (
            <TabsTrigger key={id} value={id} className="text-xs">
              {label}
            </TabsTrigger>
          ))}
        </TabsList>
      </div>
      {summaryTemplates.map(({ id, description, markdown }) => (
        <TabsContent key={id} value={id}>
          <p>{description}</p>
          <figure className="mt-2 rounded-lg bg-muted p-3">
            <figcaption className="mb-2 text-xs text-muted-foreground">
              Markdown · 摘要模板
            </figcaption>
            <pre className="text-sm leading-5 wrap-anywhere whitespace-pre-wrap">
              <code>{markdown}</code>
            </pre>
          </figure>
        </TabsContent>
      ))}
    </Tabs>
  );
}

function CompactionSteps({ activeModel, defaults }: WindowProps) {
  return (
    <>
      <Step
        step="compactTrigger"
        title="1. 何时触发压缩？"
        guide="预计用量超过压缩阈值时才提前压缩。未设置阈值时，根据模型的上下文窗口和最大输入自动计算。"
      >
        <CompactionWindow activeModel={activeModel} defaults={defaults} />
        <p>
          系统优先使用同一模型最近一次上报的上下文用量，加上后续消息的估算值。没有可用统计时，系统会估算指令、工具说明、旧摘要、历史和本轮输入。
        </p>
        <p>
          系统取上下文窗口和最大输入中较小的已知值，扣除预留量后得到自动阈值。默认预留{" "}
          {tokens(defaults.reserveTokens)} Token，小窗口最多预留约四分之一。
          自定义阈值可以让压缩提前，也可在窗口未知时单独使用。
        </p>
      </Step>
      <Step
        step="compactRetention"
        title="2. 保留哪些原文？"
        guide="retainedStart 从最近的消息开始计算。第一条保留原文的前一条消息就是本次摘要的保存边界。"
      >
        <p>
          系统从本轮提问开始往前累加，达到保留目标时，在消息边界切分。默认目标为{" "}
          {tokens(defaults.keepRecentTokens)}{" "}
          Token，小窗口最多取上限的一半。每条消息长度不同，实际保留量和条数也会变化。
        </p>
        <p>
          如果切分点落在一轮问答中间，系统会单独概括这轮的前半段。若近期原文仍然放不下，或需要应急压缩，系统会保留本轮提问，把剩余历史交给模型概括。
        </p>
      </Step>
      <Step
        step="compactSummary"
        title="3. 怎样更新摘要？"
        guide="四格计划根据旧摘要和切分位置选择模板。DSH 用所选摘要模型生成摘要，四格计划记录已压缩到哪条消息。"
      >
        <p>
          系统把待压缩的消息放进 <code>&lt;conversation&gt;</code>
          ，有旧摘要时再用 <code>&lt;previous-summary&gt;</code>{" "}
          附上。摘要模型按提示词中的 Markdown 模板输出摘要，程序把它保存为文本。
        </p>
        <SummaryTemplates />
        <p>
          摘要应保留文件路径、函数名和报错原文，用简洁中文区分用户陈述和助手建议，并以用户最新的更正为准。
        </p>
        <p>
          如果一次装不下，系统分批生成摘要，每批都会额外消耗
          Token。新摘要和进度随本轮回答一起保存，原文仍可查看。摘要失败时沿用旧进度。若模型在输出正文前报告超限，且还有历史可压缩，应急压缩成功后只重试一次。
        </p>
      </Step>
      <p className="text-xs text-muted-foreground">
        在聊天的「轨迹」中打开「上下文压缩」，可以对照每批的提示词和摘要。DSH
        源码采用{" "}
        <a
          className="underline"
          href="/deepseek-trajectory-LICENSE.txt"
          target="_blank"
          rel="noreferrer"
        >
          MIT 许可
        </a>
        。
      </p>
    </>
  );
}

function WatchdogSteps({ stopCondition }: { stopCondition: string }) {
  return (
    <>
      <Step
        step="watchdogLoop"
        title="1. 一轮能调用几次工具？"
        guide="DSH 的 AgentLoop 调度工具，把每批结果交回模型，让模型决定下一步。signal 负责传递超时和手动停止的信号。"
      >
        <p>
          没有固定的总次数上限。例如，模型可以先搜索附件，再分三次读取不同段落，最后根据四次调用的结果回答。
        </p>
        <p className="text-muted-foreground">
          工具和模型共用本轮的 45
          秒超时时间。每次请求还要能放进模型的上下文窗口。
        </p>
      </Step>
      <Step
        step="watchdogKey"
        title="2. 如何判断重复？"
        guide="callKey 把工具名和校验后的参数转成字符串。beforeToolCall 用它查询本轮的执行记录。跨批拦截时先提醒模型，再次拦截时返回 terminate 标记。DSH 在检查重复调用时，只有整批都带有这个标记时停止循环。"
      >
        <p>
          程序会逐层排序对象的字段名，保留数组元素的顺序。只调换字段位置，仍算同一次查询。换了关键词或页码，就算新查询。
        </p>
        <dl className="grid gap-2 rounded-lg bg-muted p-3">
          <dt className="text-xs text-muted-foreground">
            示例 · 同一批请求两次 <code>read_history</code>
          </dt>
          <dd className="flex items-center gap-3">
            <code className="text-xs leading-5 wrap-anywhere">
              {'{"source":"plans", "keyword":"骑行"}'}
            </code>
            <span className="shrink-0 font-medium">执行</span>
          </dd>
          <dd className="flex items-center gap-3">
            <code className="text-xs leading-5 wrap-anywhere">
              {'{"keyword":"骑行", "source":"plans"}'}
            </code>
            <span className="shrink-0 font-medium">拦截</span>
          </dd>
          <dd>这两次请求只执行一次。模型仍可继续查下一页。</dd>
        </dl>
      </Step>
      <Step
        step="watchdogResult"
        title="3. 何时能再次调用？"
        guide="上一步的 beforeToolCall 会检查上次是否失败、已执行次数和允许复查的工具列表 refreshableTools。执行后，afterToolCall 记录成败，并比较两次查询返回的内容。工具不存在或参数无效时，同一请求每批只计一次。累计三批后，如果整批请求都应停止，就结束生成。"
      >
        <p>
          首次执行失败后，模型可以在下一批重试一次。首次成功后，只有「查看近期计划」「历史检索」和「查看戒烟进度」可以用相同参数复查一次。每轮相同请求最多执行两次。
        </p>
        <p>
          例如，复查骑行计划时，内容有变化就返回新结果，完全相同就提醒模型沿用上次结果。
        </p>
        <p>{stopCondition}</p>
      </Step>
      <p className="text-xs text-muted-foreground">
        Watchdog
        由程序直接执行，无需额外调用模型。你发送下一条消息时，去重记录就会清空。
      </p>
    </>
  );
}
