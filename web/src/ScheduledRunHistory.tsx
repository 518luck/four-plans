import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, ChevronDown } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import type {
  ScheduledChat,
  ScheduledChatHistory,
  ScheduledChatRun,
} from "../../shared/contracts";
import { effortLabels } from "./aiChatModels";
import { ApiError, request } from "./api";
import ChatMarkdown from "./ChatMarkdown";
import { formatRunTime, runPreview } from "./scheduledChatView";

type OpenChat = (run: ScheduledChatRun) => void;
const statuses = { running: "运行中", succeeded: "已完成", failed: "运行失败" };

function RunResult({
  run,
  onOpenChat,
}: {
  run: ScheduledChatRun;
  onOpenChat?: OpenChat;
}) {
  const body = useRef<HTMLDivElement>(null);
  const [clipped, setClipped] = useState(false);
  const [expanded, setExpanded] = useState(false);
  useLayoutEffect(() => {
    const content = body.current?.firstElementChild;
    if (!content) return;
    const observer = new ResizeObserver(() =>
      setClipped(content.scrollHeight > 220),
    );
    observer.observe(content);
    return () => observer.disconnect();
  }, [run.result]);

  return (
    <div className="schedule-result">
      <p className="schedule-meta">
        {run.scheduledAt ? "定时运行" : "手动运行"} · {run.model}
        {run.reasoningEffort && ` · ${effortLabels[run.reasoningEffort]}`}
      </p>
      {run.status === "running" ? (
        <p className="ai-chat-wait" role="status">
          <Spinner /> 正在生成回复…
        </p>
      ) : run.error ? (
        <Alert variant="destructive">
          <AlertDescription>运行失败，{run.error}</AlertDescription>
        </Alert>
      ) : run.result ? (
        <>
          <div
            className="schedule-preview"
            ref={body}
            data-clipped={clipped && !expanded}
          >
            <ChatMarkdown text={run.result} />
          </div>
          <div className="schedule-links">
            {clipped && (
              <Button
                variant="ghost"
                size="sm"
                aria-expanded={expanded}
                onClick={() => setExpanded(!expanded)}
              >
                {expanded ? "收起" : "显示更多"}{" "}
                <ChevronDown data-icon="inline-end" />
              </Button>
            )}
            {run.sessionId && (
              <Button
                variant="ghost"
                size="sm"
                disabled={!onOpenChat}
                onClick={() => onOpenChat?.(run)}
              >
                打开聊天 <ArrowUpRight data-icon="inline-end" />
              </Button>
            )}
          </div>
        </>
      ) : (
        <p className="schedule-meta">这次运行的聊天已删除。</p>
      )}
    </div>
  );
}

export default function ScheduledRunHistory({
  task,
  onOpenChat,
  onUnauthorized,
}: {
  task: ScheduledChat;
  onOpenChat?: OpenChat;
  onUnauthorized: () => void;
}) {
  const [history, setHistory] = useState<ScheduledChatHistory>();
  const [before, setBefore] = useState<number>();
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!task.lastRunId) return;
    const controller = new AbortController();
    const { signal } = controller;
    const query = before ? `?before=${before}` : "";
    setLoading(true);
    setError("");
    void request<ScheduledChatHistory>(
      `/api/scheduled-tasks/${task.id}/runs${query}`,
      { signal },
    )
      .then((page) => {
        if (!signal.aborted)
          setHistory((previous) => ({
            runs:
              before && previous ? [...previous.runs, ...page.runs] : page.runs,
            nextBefore: page.nextBefore,
          }));
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [task.id, task.lastRunId, before, revision, onUnauthorized]);

  const [latest, ...older] = history?.runs ?? [];
  return (
    <>
      <section>
        <h3 className="schedule-meta">
          {latest?.status === "running" ? "本次运行" : "上次运行"}
          {latest && (
            <time dateTime={latest.startedAt}>
              {formatRunTime(latest.startedAt)}
            </time>
          )}
        </h3>
        {latest ? (
          <RunResult run={latest} onOpenChat={onOpenChat} />
        ) : !task.lastRunId ? (
          <div className="schedule-result">
            <p>还没有运行记录。可以点「立即运行」试一下。</p>
            <p className="schedule-meta">任务说明</p>
            <p className="whitespace-pre-wrap">{task.prompt}</p>
            <p className="schedule-meta">
              {task.model} ·{" "}
              {task.reasoningEffort
                ? effortLabels[task.reasoningEffort]
                : "模型默认"}{" "}
              · {task.newChat ? "每次新建聊天" : "沿用同一聊天"}
            </p>
          </div>
        ) : null}
      </section>
      {latest && (
        <>
          <Separator />
          <section>
            <h3 className="schedule-meta">历史运行记录</h3>
            {older.length === 0 && (
              <p className="schedule-meta">暂无历史运行记录</p>
            )}
            {older.map((run) => (
              <Collapsible key={run.id} className="schedule-previous">
                <CollapsibleTrigger render={<Button variant="ghost" />}>
                  <span className="grid min-w-0 gap-1 text-left">
                    <time dateTime={run.startedAt}>
                      {formatRunTime(run.startedAt)}
                    </time>
                    <span className="truncate text-xs text-muted-foreground">
                      {run.error ||
                        (run.result ? runPreview(run.result) : "聊天已删除")}
                    </span>
                  </span>
                  <span>{statuses[run.status]}</span>
                  <ChevronDown data-icon="inline-end" />
                </CollapsibleTrigger>
                <CollapsibleContent>
                  <RunResult run={run} onOpenChat={onOpenChat} />
                </CollapsibleContent>
              </Collapsible>
            ))}
          </section>
        </>
      )}
      {loading ? (
        <p className="ai-chat-wait" role="status">
          <Spinner /> 正在读取运行记录…
        </p>
      ) : error ? (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            <Button
              variant="link"
              size="sm"
              onClick={() => setRevision((n) => n + 1)}
            >
              重试
            </Button>
          </AlertDescription>
        </Alert>
      ) : (
        history?.nextBefore && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => setBefore(history.nextBefore!)}
          >
            加载更早的记录
          </Button>
        )
      )}
    </>
  );
}
