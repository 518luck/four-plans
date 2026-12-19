import { useState, type ReactNode } from "react";
import { ChevronDown, CodeXml } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { AiChatTool } from "../../shared/contracts";
import Modal from "./Modal";

declare const __CHAT_EXTENSION_SOURCE__: typeof import("../scripts/chatExtensionSource").chatExtensionSource;

function Step({
  step,
  title,
  guide,
  children,
}: {
  step: keyof typeof __CHAT_EXTENSION_SOURCE__;
  title: string;
  guide: string;
  children: ReactNode;
}) {
  return (
    <Collapsible>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-base font-semibold">{title}</h3>
        <CollapsibleTrigger
          aria-label={"查看源码 · " + title}
          render={<Button variant="outline" size="sm" />}
        >
          <CodeXml data-icon="inline-start" />
          源码
          <ChevronDown data-icon="inline-end" />
        </CollapsibleTrigger>
      </div>
      <CollapsibleContent>
        <p className="text-muted-foreground">{guide}</p>
        {__CHAT_EXTENSION_SOURCE__[step].map(({ file, start, end, code }) => (
          <figure
            key={file + start}
            className="grid min-w-0 gap-1.5 pt-3 last:pb-3"
          >
            <figcaption className="font-mono text-xs text-muted-foreground">
              cloudflare/src/{file} · L{start}
              {end !== start && "–" + end}
            </figcaption>
            <pre className="rounded-lg bg-muted p-3 text-xs leading-5 wrap-anywhere whitespace-pre-wrap">
              <code>{code}</code>
            </pre>
          </figure>
        ))}
      </CollapsibleContent>
      <div className="flex flex-col gap-2">{children}</div>
    </Collapsible>
  );
}

export default function ChatExtensionPrinciple({
  title,
  onClose,
  extension,
  details,
}: {
  title: string;
  onClose: () => void;
  extension: NonNullable<AiChatTool["extension"]>;
  details: { condition: string; example: string };
}) {
  const [open, setOpen] = useState(false);
  const back = () => setOpen(false);
  return (
    <>
      <Button
        variant="outline"
        size="sm"
        className="w-17"
        aria-haspopup="dialog"
        onClick={() => setOpen(true)}
      >
        原理
      </Button>
      {open && (
        <Modal
          fixedHeight
          title={title}
          headerAction={
            <Button
              size="sm"
              variant="outline"
              className="w-17"
              aria-label={
                extension.name === "generate_title" ? "返回设置" : "返回详情"
              }
              onClick={back}
            >
              返回
            </Button>
          }
          onClose={back}
          onCloseButton={onClose}
        >
          <div className="flex flex-col gap-5 p-5 text-sm leading-relaxed sm:p-6">
            {extension.name === "generate_title" ? (
              <TitleSteps
                prompt={extension.prompt}
                condition={details.condition}
                question={details.example}
              />
            ) : extension.name === "compact_context" ? (
              <CompactionSteps condition={details.condition} />
            ) : (
              <WatchdogSteps limit={details.example} />
            )}
          </div>
        </Modal>
      )}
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
          即使跟随聊天模型，这次独立请求也会额外消耗 Token，不占用工具调用次数。
        </p>
      </Step>
      <Step
        step="titleRequest"
        title="2. 模型会收到什么？"
        guide="在 generateChatTitle 里，instruction 是标题提示词，question 和 answer 是首轮问答。程序用 binding 指定的模型或本轮聊天模型，通过 requestLlmText 发出请求。"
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

function CompactionSteps({ condition }: { condition: string }) {
  return (
    <>
      <Step
        step="compactTrigger"
        title="1. 何时触发压缩？"
        guide="loadChatContext 用 estimated 表示预计输入量，用 threshold 表示压缩阈值。预算未知时，countExceeded 还会单独检查尚未压缩的消息条数。"
      >
        <p>
          预计输入量包括系统指令、工具说明、本轮提问、旧摘要和历史消息。
          {condition}
        </p>
        <p className="text-muted-foreground">
          例如，输入预算为 10,000 Token 时，预留 2,000，超过 8,000
          就会尝试压缩。
        </p>
      </Step>
      <Step
        step="compactRetention"
        title="2. 保留哪些原文？"
        guide="recent 按从新到旧排列。fitHistory 逐条扣减可用额度，放不下就停。如果最早留下的是一条孤立的回答，retained.pop() 会把它移回待压缩的历史。"
      >
        <p>
          程序从最新一轮往前保留完整问答，最多用输入预算的一半，上限为 20,000
          Token。预算未知时，最多留下最近 12 条原文。
        </p>
        <dl className="grid gap-2 rounded-lg bg-muted p-3">
          <dt className="text-xs text-muted-foreground">
            示例 · 预算未知，首次压缩，已有 13 轮简短问答
          </dt>
          <dd>一问一答算 2 条，共 26 条，超过 24 条的触发门槛。</dd>
          <dd>
            <strong>第 1～7 轮</strong>的 14 条消息交给模型写成摘要。
          </dd>
          <dd>
            <strong>第 8～13 轮</strong>的 12
            条消息保留原文，和摘要一起用于本轮回答。
          </dd>
        </dl>
      </Step>
      <Step
        step="compactSummary"
        title="3. 怎样更新摘要？"
        guide="summaryPrompt 规定摘要的六个部分。payload 将 previousSummary 和 messages 打包成 JSON，model.summarize 逐批更新摘要。checkpoint.through 标记最后一条已压缩消息。"
      >
        <p>
          当前聊天模型分批阅读较早的消息，逐批更新旧摘要，每批都会额外消耗
          Token。新摘要和压缩进度随本轮回答一起保存，聊天原文仍可查看。
        </p>
        <p>
          如果摘要请求失败，程序会沿用旧摘要和能放下的近期原文。如果模型在输出正文前报告输入超限，且还有历史可压缩，程序会尝试再压缩一次，成功后重试回答。
        </p>
      </Step>
      <p className="text-xs text-muted-foreground">
        在聊天的「轨迹」中打开「上下文压缩」，可以对照每批的触发条件、保留条数、提示词和摘要。
      </p>
    </>
  );
}

function WatchdogSteps({ limit }: { limit: string }) {
  return (
    <>
      <Step
        step="watchdogBudget"
        title="1. 工具次数怎么算？"
        guide="每次收到模型的完整消息，程序先数出其中的 toolCall，累加到 calls。超过 maxToolCalls 时，程序在分发工具之前就会停止。"
      >
        <p>你发送一条消息就开始新的一轮。{limit}</p>
        <p className="text-muted-foreground">
          同一批里的请求逐个计数。如果只剩 1 次额度，模型却同时请求 2
          次工具，这一批都不会执行。
        </p>
      </Step>
      <Step
        step="watchdogKey"
        title="2. 如何判断重复？"
        guide="callKey 把工具名和校验后的参数转成字符串。beforeToolCall 用这个字符串查 attempts，发现同一批里已有相同请求，就拦截后来的请求。"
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
          <dd>工具实际执行了 1 次，已用 2 次额度，还剩 1 次。</dd>
        </dl>
      </Step>
      <Step
        step="watchdogResult"
        title="3. 何时能再次调用？"
        guide="上一步的 beforeToolCall 会检查上次是否失败、已执行次数和允许复查的工具列表 refreshableTools。执行后，afterToolCall 记录成败，并比较两次查询返回的内容。"
      >
        <p>
          首次执行失败后，模型可以在下一批重试一次。首次成功后，只有「查看近期计划」「历史检索」和「查看戒烟进度」可以用相同参数复查一次。每轮相同请求最多执行两次。
        </p>
        <p>
          例如，上面的骑行计划查到了结果，模型还可以用最后 1
          次额度复查。内容有变化就返回新结果，完全相同就提醒模型沿用上次结果。
        </p>
      </Step>
      <p className="text-xs text-muted-foreground">
        Watchdog
        由程序直接执行，无需额外调用模型。你发送下一条消息时，调用次数和去重记录一起重置。
      </p>
    </>
  );
}
