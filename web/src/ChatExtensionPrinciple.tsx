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
        guide="采集器从 DSH 会话收到工具开始与结束事件，从 Pi 单次调用收到进度更新。publish 把同一条记录的新状态发给网页。"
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
        guide="replyOffset 表示调用前已有多少正文。groupToolCalls 按位置分组，按每段思考之前的工具数插入思考过程。toolAction 查出中文名称，summarize 在每组里按名称计数。"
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
                state: "complete",
                replyOffset: first.length,
              },
              {
                id: "b",
                toolName: "read",
                state: "complete",
                replyOffset: first.length,
              },
              {
                id: "c",
                toolName: "grep",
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
          即使跟随聊天模型，生成标题也是一次独立请求，会额外消耗 Token。
        </p>
      </Step>
      <Step
        step="titleRequest"
        title="2. 模型会收到什么？"
        guide="在 generateChatTitle 里，instruction 是标题提示词，question 和 answer 是首轮问答。程序用 binding 指定的模型或本轮聊天模型，由 requestChatText 调用 DSH 的 ctx.llm.stream 生成标题。"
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
            压缩阈值为 {tokens(plan.limit)} −{" "}
            {tokens(plan.settings.reserveTokens)} ={" "}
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

const summaryTemplates = [
  {
    id: "initial",
    label: "首次生成",
    description:
      "第一次压缩时，模型从较早的对话中提取六类信息，供后续对话使用。",
    markdown: `## 目标
[用户想完成什么？有多个目标时逐项列出]

## 约束与偏好
- [用户明确提出的限制、偏好或要求，未提及时填「无」]

## 当前进度
### 已完成
- [x] [已完成的任务或修改]
### 进行中
- [ ] [正在做的事]
### 遇到的阻碍
- [阻止任务继续推进的问题]

## 关键决策
- **[决定]**（[简要理由]）

## 下一步计划
1. [按执行顺序列出后续行动]

## 关键上下文
- [继续任务需要的数据、示例或参考资料，没有则填「无」]`,
  },
  {
    id: "update",
    label: "增量更新",
    description:
      "再次压缩时，模型把新进展合并进旧摘要，输出完整的六节内容。例如，任务完成后会从「进行中」移到「已完成」。",
    markdown: `## 目标
[保留原有目标，补充新增目标]

## 约束与偏好
- [保留仍适用的要求，补充新发现的限制和偏好]

## 当前进度
### 已完成
- [x] [保留之前完成的事项，加入本次完成的事项]
### 进行中
- [ ] [更新仍在进行的任务]
### 遇到的阻碍
- [列出当前阻碍，移除已解决的问题]

## 关键决策
- **[决定]**（[简要理由]，保留先前决定并补充新决定）

## 下一步计划
1. [根据最新进度重新安排后续行动]

## 关键上下文
- [保留重要资料，补充新信息，移除不再相关的内容]`,
  },
  {
    id: "split",
    label: "单轮拆分",
    description:
      "如果切分点落在同一轮问答中间，Pi 会把这轮的前半段单独概括，附在历史摘要后。模型只总结已看到的内容，后半段保留原文。",
    markdown: `## 原始请求
[用户在这一轮提出了什么请求？]

## 已有进展
- [前半段已经做出的关键决定和完成的工作]

## 继续所需的上下文
- [理解后半段需要哪些信息？不要推测后续消息]`,
  },
];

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
              Markdown · 中文对照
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
        guide="compactionPlan 取上下文窗口和最大输入中较小的值，shouldCompact 用严格大于号判断。等于阈值时仍会正常发送。"
      >
        <CompactionWindow activeModel={activeModel} defaults={defaults} />
        <p>
          Pi
          优先使用同一模型最近一次上报的上下文用量，加上后续消息的估算值。没有可用统计时，系统会估算指令、工具说明、旧摘要、历史和本轮输入。
        </p>
        <p>
          Pi 默认预留 {tokens(defaults.reserveTokens)}{" "}
          Token。对较小的窗口，项目将预留量限制在可用上限的四分之一左右。模型配置优先，缺失时按官方地址和模型
          ID 查目录。
        </p>
      </Step>
      <Step
        step="compactRetention"
        title="2. 保留哪些原文？"
        guide="prepareCompaction 调用 findProjectedCutPoint。firstKeptEntryId 指向首条保留原文，前一条就是本次摘要的保存边界。"
      >
        <p>
          Pi 从本轮提问开始往前累加，达到保留目标时，在消息边界切分。默认目标为{" "}
          {tokens(defaults.keepRecentTokens)}{" "}
          Token，小窗口最多取上限的一半。每条消息长度不同，实际保留量和条数也会变化。
        </p>
        <p>
          如果切分点落在一轮问答中间，Pi
          会单独概括这轮的前半段。若近期原文仍然放不下，或需要应急压缩，系统会保留本轮提问，把剩余历史交给模型概括。
        </p>
      </Step>
      <Step
        step="compactSummary"
        title="3. 怎样更新摘要？"
        guide="对照 Pi 的英文模板，查看 generateSummaryWithUsage 如何根据 previousSummary 选择首次生成或增量更新。单轮拆分时，compact 还会追加前半轮的摘要。项目用 checkpoint 记录已压缩到哪条消息。"
      >
        <p>
          Pi 把待压缩的消息放进 <code>&lt;conversation&gt;</code>
          ，有旧摘要时再用 <code>&lt;previous-summary&gt;</code>{" "}
          附上。当前聊天模型按提示词中的 Markdown
          模板输出摘要，程序把它保存为文本。
        </p>
        <SummaryTemplates />
        <p>
          Pi
          要求保留文件路径、函数名和报错原文。四格计划还要求用简洁中文区分用户陈述和助手建议，并以用户最新的更正为准。点「源码」可查看英文模板和项目追加的提示词。
        </p>
        <p>
          如果一次装不下，系统分批调用 Pi，每批都会额外消耗
          Token。新摘要和进度随本轮回答一起保存，原文仍可查看。摘要失败时沿用旧进度。若模型在输出正文前报告超限，且还有历史可压缩，应急压缩成功后只重试一次。
        </p>
      </Step>
      <p className="text-xs text-muted-foreground">
        在聊天的「轨迹」中打开「上下文压缩」，可以对照每批的提示词和摘要。Pi
        源码采用{" "}
        <a
          className="underline"
          href="/pi-LICENSE.txt"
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
