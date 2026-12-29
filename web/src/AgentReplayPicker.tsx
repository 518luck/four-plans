import { useCallback, useEffect, useState, type ReactNode } from "react";
import {
  ArrowLeft,
  ChevronRight,
  MessageCircle,
  Pin,
  RefreshCw,
  Search,
} from "lucide-react";
import type { AiChatSessionSummary } from "../../shared/contracts";
import type { TracePage, TraceRun } from "../../shared/trajectory";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import { ApiError, getAiChatSession, getChatTrajectory } from "./api";
import { formatRunTime } from "./scheduledChatView";
import { traceStates } from "./agentReplay";
import SelectField from "./SelectField";
import { useChatCatalog } from "./useChatCatalog";
import { useChatHistory } from "./useChatHistory";

type ReplayProps = {
  onUnauthorized: () => void;
  children: (run: TraceRun, answer?: string) => ReactNode;
};

function loadFailure(message: string, retry: () => void) {
  return (
    <div
      role="alert"
      className="flex items-center gap-2 text-sm text-destructive"
    >
      {message}
      <Button type="button" variant="outline" size="sm" onClick={retry}>
        重试
      </Button>
    </div>
  );
}

export default function AgentReplayPicker(props: ReplayProps) {
  const history = useChatHistory("chat", props.onUnauthorized);
  const [session, setSession] = useState<AiChatSessionSummary>();
  const [revision, setRevision] = useState(0);
  if (session)
    return (
      <SessionReplay
        key={revision}
        {...props}
        session={session}
        onBack={() => setSession(undefined)}
        onRefresh={() => setRevision(revision + 1)}
      />
    );

  const pending = history.settledTerm !== history.query.trim();
  return (
    <section className="rounded-xl border border-border p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-semibold">选择普通聊天</h2>
        <InputGroup className="max-w-full @min-[500px]/chat-more:w-72">
          <InputGroupInput
            type="search"
            aria-label="搜索聊天标题或正文"
            placeholder="搜索聊天标题或正文…"
            maxLength={80}
            value={history.query}
            onChange={(event) => history.setQuery(event.target.value)}
          />
          <InputGroupAddon>
            <Search aria-hidden="true" />
          </InputGroupAddon>
        </InputGroup>
      </div>
      <div className="max-h-[min(52dvh,30rem)] overflow-y-auto text-sm text-muted-foreground">
        {!pending &&
          history.sessions.map((item) => {
            const Icon = item.pinned ? Pin : MessageCircle;
            return (
              <Button
                key={item.id}
                type="button"
                variant="ghost"
                className="h-auto w-full justify-start gap-3 py-3 text-left focus-visible:ring-inset"
                onClick={() => setSession(item)}
              >
                <Icon aria-hidden="true" />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-foreground">
                    {item.title}
                  </span>
                  {item.match && (
                    <span className="block truncate text-xs font-normal">
                      {item.match}
                    </span>
                  )}
                </span>
                <time
                  dateTime={item.updatedAt}
                  className="text-xs font-normal tabular-nums"
                >
                  {formatRunTime(item.updatedAt)}
                </time>
                <ChevronRight aria-hidden="true" />
              </Button>
            );
          })}
        {pending || history.loading ? (
          <p role="status" className="py-5 text-center">
            正在读取聊天…
          </p>
        ) : history.error ? (
          loadFailure(history.error, history.retry)
        ) : !history.sessions.length ? (
          <p role="status" className="py-5 text-center">
            {history.settledTerm ? "没有匹配的聊天" : "暂无普通聊天"}
          </p>
        ) : (
          history.nextCursor && (
            <Button
              type="button"
              variant="ghost"
              className="w-full"
              onClick={history.loadMore}
            >
              加载更多聊天
            </Button>
          )
        )}
      </div>
    </section>
  );
}

function turnLabel(run: TraceRun) {
  const question = run.records.find((record) => record.kind === "user")?.text;
  const title = question?.split("\n", 1)[0].slice(0, 60);
  const status = run.records.length ? traceStates[run.state] : "未记录轨迹";
  return [run.turn && `第 ${run.turn} 轮`, status, title]
    .filter(Boolean)
    .join(" · ");
}

function SessionReplay({
  session,
  onUnauthorized,
  onBack,
  onRefresh,
  children,
}: ReplayProps & {
  session: AiChatSessionSummary;
  onBack: () => void;
  onRefresh: () => void;
}) {
  const [page, setPage] = useState<TracePage>();
  const [selected, setSelected] = useState<string>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const before = page?.nextCursor ?? null;
  useEffect(() => {
    if (!busy) return;
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    void getChatTrajectory(session.id, before, signal).then(
      (older) => {
        if (signal.aborted) return;
        setPage((current) => ({
          runs: [...older.runs, ...(current?.runs ?? [])],
          nextCursor: older.nextCursor,
        }));
        setBusy(false);
      },
      (cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
        setBusy(false);
      },
    );
    return () => controller.abort();
  }, [session.id, busy, before, onUnauthorized]);

  const run = page?.runs.find(({ id }) => id === selected) ?? page?.runs.at(-1);
  // Failed and interrupted attempts have no corresponding saved reply.
  const replies = useChatCatalog(
    run?.state === "complete",
    useCallback(async () => {
      const { messages } = await getAiChatSession(session.id);
      return new Map(
        messages
          .filter((m) => m.role === "assistant")
          .map((m) => [m.id, m.content]),
      );
    }, [session.id]),
    onUnauthorized,
  );
  const answer =
    run?.state === "complete" ? replies.items?.get(run.id) : undefined;

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          aria-label={`更换聊天，当前为${session.title}`}
          className="min-w-0 max-w-[calc(100%-2.75rem)] justify-start @min-[600px]/chat-more:max-w-[32%]"
          onClick={onBack}
        >
          <ArrowLeft aria-hidden="true" />
          <span className="truncate">{session.title}</span>
        </Button>
        {page && run && (
          <div className="order-last flex min-w-0 flex-1 basis-full items-center gap-2 @min-[600px]/chat-more:order-none @min-[600px]/chat-more:basis-0">
            <SelectField
              aria-label="选择回放轮次"
              value={run.id}
              onValueChange={setSelected}
              items={page.runs
                .map((item) => ({
                  value: item.id,
                  label: turnLabel(item),
                }))
                .reverse()}
            />
            {page.nextCursor && (
              <Button
                type="button"
                variant="outline"
                disabled={busy}
                onClick={() => setBusy(true)}
              >
                更早轮次
              </Button>
            )}
          </div>
        )}
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="ml-auto"
          aria-label="刷新轨迹"
          title="刷新轨迹"
          disabled={busy}
          onClick={onRefresh}
        >
          <RefreshCw aria-hidden="true" />
        </Button>
      </div>
      {busy && <p role="status">正在读取轨迹…</p>}
      {error && loadFailure(error, () => setBusy(true))}
      {page && !run && <p role="status">这段聊天还没有保存的轮次。</p>}
      {run?.state === "complete" &&
        replies.loadError &&
        loadFailure("无法读取已保存的回复", replies.retry)}
      {run &&
        (run.records.length ? (
          children(run, answer)
        ) : (
          <div className="rounded-lg bg-muted p-4 text-sm">
            <p className="text-muted-foreground">
              本轮未记录轨迹，无法逐步回放。
            </p>

            {answer && (
              <p className="mt-3 whitespace-pre-wrap wrap-anywhere">{answer}</p>
            )}
          </div>
        ))}
    </>
  );
}
