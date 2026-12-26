import type { CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import type { AiChatMessage, ChatUsage } from "../../shared/contracts";
import { modelWindow } from "../../shared/chatWindow.mts";
import type { getChatModels } from "./aiChatModels";
import {
  chatContext,
  formatDuration,
  formatElapsed,
  formatTokens,
  outputSpeed,
} from "./chatContext";

const format = new Intl.NumberFormat("zh-CN").format;
const panel =
  "w-fit max-w-[calc(100vw-1rem)] gap-2 rounded-xl px-3.5 py-3 text-[13px] tabular-nums";
const row =
  "flex items-center justify-between gap-6 [&_dt]:text-muted-foreground";
type ChatModels = ReturnType<typeof getChatModels>;

export function ChatContextMeter({
  messages,
  models,
}: {
  messages: AiChatMessage[];
  models: ChatModels;
}) {
  const { contextWindow, catalogWindow, inputTokenLimit } = modelWindow(
    models.spec,
  );
  const { tokens, percent, label, estimated } = chatContext(
    messages,
    contextWindow,
  );
  const usage = messages.at(-1)?.usage;
  const value = (estimated ? "约 " : "") + label;
  if (tokens === undefined && !contextWindow && !inputTokenLimit) return null;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="chat-context"
            aria-label={
              percent === undefined ? "查看上下文" : "上下文占用 " + value
            }
            title="查看上下文和生成速度"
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
        {percent !== undefined && <span>{value}</span>}
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={8} className={panel}>
        <PopoverTitle className="sr-only">上下文与生成速度</PopoverTitle>
        {usage && <TurnSummary usage={usage} />}
        <dl className="grid gap-1.5">
          {(tokens !== undefined || contextWindow) && (
            <div className={row}>
              <dt>{tokens === undefined ? "窗口" : "上下文"}</dt>
              <dd>
                {estimated && "约 "}
                {tokens !== undefined && (
                  <span title={format(tokens) + " tokens"}>
                    {formatTokens(tokens)}
                  </span>
                )}
                {tokens !== undefined && contextWindow && (
                  <span className="text-muted-foreground"> / </span>
                )}
                {contextWindow && (
                  <span title={format(contextWindow) + " tokens"}>
                    {formatTokens(contextWindow)}
                  </span>
                )}
                {(tokens === undefined || !contextWindow) && " tokens"}
                {catalogWindow && (
                  <span
                    className="ml-1.5 text-xs text-muted-foreground"
                    title="窗口来自 Pi 模型目录或预设资料"
                  >
                    参考
                  </span>
                )}
              </dd>
            </div>
          )}
          {inputTokenLimit &&
            (contextWindow === undefined ||
              inputTokenLimit < contextWindow) && (
              <div className={row}>
                <dt>最大输入</dt>
                <dd title={format(inputTokenLimit) + " tokens"}>
                  {formatTokens(inputTokenLimit)} tokens
                </dd>
              </div>
            )}
        </dl>
      </PopoverContent>
    </Popover>
  );
}

function turnTotal(turn: NonNullable<ChatUsage["turn"]>) {
  return (turn.partial ? "≥ " : "") + format(turn.totalTokens) + " tokens";
}

function TurnSummary({ usage }: { usage: ChatUsage }) {
  const { timing, turn } = usage;
  const speed = outputSpeed(usage);
  const first = timing?.firstTextMs;
  return (
    <>
      {(first !== undefined || speed !== undefined) && (
        <>
          <div className="flex items-center justify-between gap-3 whitespace-nowrap font-medium">
            {first !== undefined && (
              <span title="从服务端开始处理到收到首段可见文字">
                <span className="font-normal text-muted-foreground">首字 </span>
                {formatDuration(first)}
              </span>
            )}
            {first !== undefined && speed !== undefined && (
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>
            )}
            {speed !== undefined && (
              <span title="平均输出速度，含等待和工具调用">
                {speed.toFixed(1)}{" "}
                <span className="font-normal text-muted-foreground">tok/s</span>
              </span>
            )}
          </div>
          <Separator />
        </>
      )}
      {turn && (
        <dl className={row}>
          <dt>本轮</dt>
          <dd title={turn.partial ? "仅统计已上报的请求" : undefined}>
            {turnTotal(turn)}
          </dd>
        </dl>
      )}
    </>
  );
}

export function TurnUsage({ usage }: { usage: ChatUsage }) {
  const { turn, timing } = usage;
  const summary = [
    turn && turnTotal(turn),
    timing && "总耗时 " + formatElapsed(timing.elapsedMs),
  ]
    .filter(Boolean)
    .join(" · ");
  if (!summary) return null;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={"本轮 " + summary}
            title="查看 Token 明细和生成速度"
          />
        }
      >
        {summary}
      </PopoverTrigger>
      <PopoverContent side="top" sideOffset={8} className={panel}>
        <PopoverTitle className="sr-only">本轮明细</PopoverTitle>
        <TurnSummary usage={usage} />
        <dl className="grid grid-cols-[1fr_auto] gap-x-6 gap-y-1.5 [&_dd]:text-right [&_dt]:text-muted-foreground">
          {turn && (
            <>
              <dt>输入（未缓存）</dt>
              <dd>{format(turn.input)}</dd>
              {turn.cacheRead > 0 && (
                <>
                  <dt>缓存读取</dt>
                  <dd>{format(turn.cacheRead)}</dd>
                </>
              )}
              {turn.cacheWrite > 0 && (
                <>
                  <dt>缓存写入</dt>
                  <dd>{format(turn.cacheWrite)}</dd>
                </>
              )}
              <dt>输出</dt>
              <dd>{format(turn.output)}</dd>
            </>
          )}
          {timing && (
            <>
              <dt>总耗时</dt>
              <dd>{formatDuration(timing.elapsedMs)}</dd>
            </>
          )}
        </dl>
      </PopoverContent>
    </Popover>
  );
}
