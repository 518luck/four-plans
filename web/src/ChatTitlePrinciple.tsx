import { useState, type ReactNode } from "react";
import { BookOpen, ChevronDown, CodeXml } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import Modal from "./Modal";

declare const __CHAT_TITLE_SOURCE__: typeof import("../scripts/chatTitleSource").chatTitleSource;

function Step({
  step,
  title,
  guide,
  children,
}: {
  step: keyof typeof __CHAT_TITLE_SOURCE__;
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
        {__CHAT_TITLE_SOURCE__[step].map(({ file, start, end, code }) => (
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

export default function ChatTitlePrinciple({
  title,
  onClose,
  prompt,
  condition,
  question,
}: {
  title: string;
  onClose: () => void;
  prompt: string;
  condition: string;
  question: string;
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
        <BookOpen data-icon="inline-start" />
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
              aria-label="返回设置"
              onClick={back}
            >
              返回
            </Button>
          }
          onClose={back}
          onCloseButton={onClose}
        >
          <div className="flex flex-col gap-5 p-5 text-sm leading-relaxed sm:p-6">
            <Step
              step="trigger"
              title="1. 何时生成标题？"
              guide="在 sendAiChatMessage 里，程序从 titleTool 读取开关和配置。调用 generateChatTitle 时，程序依次传入标题提示词、首轮提问 content 和最终回答 reply.text。"
            >
              <p>{condition}</p>
              <p className="text-muted-foreground">
                即使跟随聊天模型，这次独立请求也会额外消耗
                Token，不占用工具调用次数。
              </p>
            </Step>
            <Step
              step="request"
              title="2. 模型会收到什么？"
              guide="在 generateChatTitle 里，instruction 是标题提示词，question 和 answer 是首轮问答。程序用 binding 指定的模型或本轮聊天模型，通过 requestLlmText 发出请求。"
            >
              <p>
                程序把你的提问 <code>content</code> 和最终回答{" "}
                <code>reply.text</code> 分别填入 <code>question</code> 和{" "}
                <code>answer</code>，用 <code>JSON.stringify</code> 合成一条{" "}
                <code>user</code> 消息。另一条 <code>system</code>{" "}
                消息告诉模型怎么写标题。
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
              step="result"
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
          </div>
        </Modal>
      )}
    </>
  );
}
