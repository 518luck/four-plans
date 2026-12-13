import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import type { AiChatMessage, ChatUsage } from "../../shared/contracts";
import { chatContext } from "./chatContext";

const format = new Intl.NumberFormat("zh-CN").format;

export function ChatContextMeter({
  messages,
  contextWindow,
  catalogWindow,
}: {
  messages: AiChatMessage[];
  contextWindow?: number;
  catalogWindow: boolean;
}) {
  const { tokens, percent, label, estimated } = chatContext(
    messages,
    contextWindow,
  );
  const value = estimated && percent !== undefined ? "约 " + label : label;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="chat-context"
            aria-label={"上下文占用 " + value}
            title="查看上下文占用"
          />
        }
      >
        <span
          aria-hidden="true"
          className="chat-context-ring"
          style={
            {
              "--chat-usage": Math.min(percent ?? 0, 100) + "%",
            } as CSSProperties
          }
        />
        {value}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64 gap-2">
        <PopoverTitle>当前对话的上下文</PopoverTitle>
        <div className="flex justify-between tabular-nums">
          <span>
            {estimated && "约 "}
            {tokens === undefined ? "—" : format(tokens)} /{" "}
            {contextWindow ? format(contextWindow) : "—"} Tokens
          </span>
          {percent !== undefined && <span>{label}</span>}
        </div>
        <PopoverDescription>
          {tokens === undefined
            ? "这条历史回复没有用量记录，发送下一条消息后更新。"
            : estimated
              ? "模型未返回完整用量，已按本轮上下文估算。"
              : "按最近一次模型调用的输入和输出计算，回复完成后更新。"}
          {!contextWindow
            ? "当前模型的窗口大小未知。"
            : catalogWindow && "窗口大小来自 Pi 模型目录。"}
        </PopoverDescription>
      </PopoverContent>
    </Popover>
  );
}

export function TurnUsage({ usage }: { usage: ChatUsage }) {
  const { turn } = usage;
  if (!turn) return <span className="ml-2">未返回用量</span>;
  const total =
    (turn.partial ? "≥ " : "") + format(turn.totalTokens) + " Tokens";
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={"本轮用量 " + total}
            title="查看本轮用量"
          />
        }
      >
        {total}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-60 gap-2">
        <PopoverTitle>本轮用量</PopoverTitle>
        <dl className="grid grid-cols-[1fr_auto] gap-y-1 [&_dd]:text-right tabular-nums">
          <dt>输入（未缓存）</dt>
          <dd>{format(turn.input)}</dd>
          <dt>缓存读取</dt>
          <dd>{format(turn.cacheRead)}</dd>
          <dt>缓存写入</dt>
          <dd>{format(turn.cacheWrite)}</dd>
          <dt>输出</dt>
          <dd>{format(turn.output)}</dd>
          <dt>合计</dt>
          <dd>{total}</dd>
        </dl>
        <PopoverDescription>
          {turn.partial
            ? "部分请求未返回用量，仅合计已上报的 Token。"
            : "合计本轮所有模型请求，包括工具调用和历史摘要。"}
        </PopoverDescription>
      </PopoverContent>
    </Popover>
  );
}
