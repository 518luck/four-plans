import { useEffect, useState, type CSSProperties } from "react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverDescription,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import type {
  AiChatMessage,
  ChatUsage,
  LlmProviderConfig,
  QuitAdviceModelOption,
} from "../../shared/contracts";
import { sameLlmOrigin } from "../../shared/llmEndpoint.mts";
import type { getChatModels } from "./aiChatModels";
import { fetchLlmModels } from "./api";
import {
  chatContext,
  formatDuration,
  modelWindow,
  outputSpeed,
} from "./chatContext";
import { LLM_PROVIDERS } from "./llmProviders";

const format = new Intl.NumberFormat("zh-CN").format;
type ChatModels = ReturnType<typeof getChatModels>;

// Share a lookup across chats and model switches until provider settings change.
const lookups = new WeakMap<
  LlmProviderConfig,
  Promise<QuitAdviceModelOption[]>
>();

function useModelWindow({
  selectedProvider: provider,
  selected,
  spec,
}: ChatModels) {
  const [result, setResult] = useState<{
    provider: LlmProviderConfig;
    models: QuitAdviceModelOption[];
  }>();
  useEffect(() => {
    if (
      !provider ||
      spec?.contextWindow ||
      !LLM_PROVIDERS.some((preset) =>
        sameLlmOrigin(preset.baseUrl, provider.baseUrl),
      )
    )
      return;
    let active = true;
    let request = lookups.get(provider);
    if (!request) {
      request = fetchLlmModels({
        providerId: provider.id,
        protocol: provider.protocol,
        baseUrl: provider.baseUrl,
      })
        .then(({ models }) => models)
        .catch(() => []);
      lookups.set(provider, request);
    }
    void request.then((models) => {
      if (active) setResult({ provider, models });
    });
    return () => {
      active = false;
    };
  }, [provider, spec?.contextWindow]);
  const discovered =
    result && result.provider === provider
      ? result.models.find(({ id }) => id === selected?.model)
      : undefined;
  return modelWindow(spec, discovered);
}

export function ChatContextMeter({
  messages,
  models,
}: {
  messages: AiChatMessage[];
  models: ChatModels;
}) {
  const { contextWindow, catalogWindow, inputTokenLimit } =
    useModelWindow(models);
  const { tokens, percent, label, estimated } = chatContext(
    messages,
    contextWindow,
  );
  const usage = messages.at(-1)?.usage;
  const value = (estimated ? "约 " : "") + label;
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
              percent === undefined ? "查看用量" : "上下文占用 " + value
            }
            title="查看上下文和本轮用量"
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
        {percent === undefined ? "用量" : value}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64 gap-2 tabular-nums">
        <PopoverTitle className="flex items-center gap-2">
          上下文
          {catalogWindow && (
            <span
              className="text-xs font-normal text-muted-foreground"
              title="窗口来自 Pi 模型目录或预设资料"
            >
              参考窗口
            </span>
          )}
          {percent !== undefined && <span className="ml-auto">{value}</span>}
        </PopoverTitle>
        {tokens !== undefined ? (
          <div>
            {estimated && "约 "}
            {format(tokens)}
            {contextWindow && " / " + format(contextWindow)} Tokens
          </div>
        ) : (
          contextWindow && <div>模型窗口 {format(contextWindow)} Tokens</div>
        )}
        {!contextWindow && (
          <PopoverDescription>
            {inputTokenLimit
              ? "最大输入 " + format(inputTokenLimit) + " Tokens"
              : "未获取到模型窗口"}
          </PopoverDescription>
        )}
        {usage ? (
          <>
            <Separator />
            <TurnSummary usage={usage} />
          </>
        ) : (
          messages.length > 0 && (
            <PopoverDescription>这条回复未记录用量</PopoverDescription>
          )
        )}
      </PopoverContent>
    </Popover>
  );
}

function turnTotal({ turn }: ChatUsage) {
  return turn
    ? (turn.partial ? "≥ " : "") + format(turn.totalTokens) + " Tokens"
    : "未返回用量";
}

function TurnSummary({ usage }: { usage: ChatUsage }) {
  const { timing } = usage;
  const speed = outputSpeed(usage);
  return (
    <>
      <div className="flex justify-between font-medium">
        本轮用量<span>{turnTotal(usage)}</span>
      </div>
      {timing && (
        <dl className="flex justify-between gap-2 text-xs [&_dt]:text-muted-foreground [&_dd]:mt-1 [&_dd]:text-sm">
          {timing.firstTextMs !== undefined && (
            <div>
              <dt title="从服务端开始处理到收到首段可见文字">首字</dt>
              <dd>{formatDuration(timing.firstTextMs)}</dd>
            </div>
          )}
          {speed !== undefined && (
            <div>
              <dt title="本轮输出 Token ÷ 总耗时，含等待和工具调用">均速</dt>
              <dd>{speed.toFixed(1)} tok/s</dd>
            </div>
          )}
          <div>
            <dt>总耗时</dt>
            <dd>{formatDuration(timing.elapsedMs)}</dd>
          </div>
        </dl>
      )}
      {usage.turn?.partial && (
        <PopoverDescription>仅统计已上报的请求</PopoverDescription>
      )}
    </>
  );
}

export function TurnUsage({ usage }: { usage: ChatUsage }) {
  const { turn } = usage;
  const total = turnTotal(usage);
  if (!turn && !usage.timing) return <span className="ml-2">{total}</span>;
  return (
    <Popover>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            aria-label={"本轮用量 " + total}
            title="查看本轮用量和速度"
          />
        }
      >
        {total}
      </PopoverTrigger>
      <PopoverContent side="top" className="w-64 gap-2 tabular-nums">
        <PopoverTitle className="sr-only">本轮用量明细</PopoverTitle>
        <TurnSummary usage={usage} />
        {turn && (
          <>
            <Separator />
            <dl className="grid grid-cols-[1fr_auto] gap-y-1 [&_dd]:text-right [&_dt]:text-muted-foreground">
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
            </dl>
          </>
        )}
      </PopoverContent>
    </Popover>
  );
}
