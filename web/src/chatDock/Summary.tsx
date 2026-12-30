import { errorFields, logger } from "../../../shared/logger.ts";
import { originalFile } from "../chatFiles/artifacts";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  MessageCircle,
  MessageSquarePlus,
  Trash2,
  BookOpen,
  ArrowUpRight,
  Check,
  FileText,
  Eye,
  Globe,
  ListTree,
  LocateFixed,
  PanelRight,
  Square,
  Workflow,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverTrigger,
  PopoverContent,
  PopoverTitle,
} from "@/components/ui/popover";
import type { Context } from "@deepseek-ai/cordis";
import type { BoardView } from "../../../shared/contracts";
import type { ChatSlotProps, TabProps } from "../chatPlugins/host";
import { overviewRun, type OverviewPage } from "../../../shared/chatOverview";
import type { TraceStream } from "../trajectory/stream";
import { visibleSummary, type ChatDock } from "./dock";
import { ChatAttachments } from "../ChatAttachments";
import { ApiError, request } from "../api";
import { summarize } from "./aggregate";
export type Overview = {
  assistant?: string;
  sides: import("./SideChat").Sides;
  dock: ChatDock;
  stream: TraceStream;
  locate: (id: string, trajectory?: boolean) => void;
  active?: string;
  failedId?: string;
  onReloadBoard: () => void;
  onBoardView: (view: BoardView) => void;
  stop: () => void;
};
type Props = ChatSlotProps & {
  sessionId: string;
  sessionBinding?: import("@deepseek-ai/dsh-api-session-controller/client").SessionBinding;
};
function SessionStatus({
  session,
}: {
  session: NonNullable<Props["sessionBinding"]>["session"];
}) {
  const running = useSyncExternalStore(
    (handler) => session.subscribe(handler),
    () => session.getSnapshot().running,
  );
  return running ? (
    <span role="status" className="text-xs font-normal">
      正在生成
    </span>
  ) : null;
}
function useSummary(sessionId: string, { overview, messages }: ChatSlotProps) {
  const [open, setOpen] = useState(false);
  const layout = overview?.dock.surface.layout;
  const visible = layout && visibleSummary(layout);
  const docked = !!visible || !!layout?.expanded;
  const enabled = !!sessionId && (!!visible || (open && !docked));
  const active = overview?.active;
  useEffect(() => {
    if (docked) setOpen(false);
  }, [docked]);
  const [originals, available] = useState<string[]>([]);
  const [history, setHistory] = useState<OverviewPage>({
    turnIds: [],
    runs: [],
    outputs: [],
    nextCursor: null,
  });
  const [error, fail] = useState(false);
  const [retry, refresh] = useState(0);
  // A different tab can finish and mark a task as seen between polls.
  // Revalidate on return, deferring the request while the summary is closed.
  useEffect(() => {
    function resume() {
      if (!document.hidden) refresh((n) => n + 1);
    }
    document.addEventListener("visibilitychange", resume);
    return () => document.removeEventListener("visibilitychange", resume);
  }, []);
  const cache = useRef<{
    sessionId: string;
    history?: OverviewPage;
    files?: string;
    revision?: string;
  }>({ sessionId });
  const last = messages.at(-1)?.id;
  // Another tab can finish a failed run without adding a committed message.
  const revision = JSON.stringify([
    messages.length,
    last,
    active,
    overview?.failedId,
    retry,
  ]);
  const files = enabled
    ? messages.flatMap((m) => m.attachments?.map((a) => a.path) ?? []).join(",")
    : "";
  useEffect(() => {
    if (!enabled) return;
    if (cache.current.sessionId !== sessionId) cache.current = { sessionId };
    const saved = cache.current;
    if (saved.revision === revision && saved.files === files) return;
    const controller = new AbortController();
    const { signal } = controller;
    const url = "/api/chat/sessions/" + sessionId;
    async function load() {
      const previous = saved.history;
      const anchor = previous?.turnIds.at(-1);
      const pages: OverviewPage[] = [];
      let cursor: string | null = null;
      do {
        const page: OverviewPage = await request(
          url +
            "/overview" +
            (cursor ? "?before=" + encodeURIComponent(cursor) : ""),
          { signal },
        );
        if (signal.aborted) return;
        // Render the latest turns immediately, but only cache a complete history.
        if (!previous && pages.length === 0 && page.nextCursor)
          setHistory(page);
        pages.push(page);
        cursor = page.nextCursor;
        // Include the overlapping page: a formerly running trace may have settled.
        if (cursor && previous && anchor && page.turnIds.includes(anchor)) {
          const keep = previous.turnIds.indexOf(page.turnIds[0]);
          if (keep < 0) continue;
          const ids = previous.turnIds.slice(0, keep);
          const known = new Set(ids);
          pages.push({
            turnIds: ids,
            runs: previous.runs.filter((r) => known.has(r.id)),
            outputs: previous.outputs.filter((o) => known.has(o.messageId)),
            nextCursor: null,
          });
          break;
        }
      } while (cursor);
      pages.reverse();
      const merged = {
        turnIds: pages.flatMap((p) => p.turnIds),
        runs: pages.flatMap((p) => p.runs),
        outputs: pages.flatMap((p) => p.outputs),
        nextCursor: null,
      };
      saved.history = merged;
      saved.revision = revision;
      setHistory(merged);
    }
    async function paths() {
      if (saved.files === files) return;
      const entries = files
        ? await request<string[]>(url + "/originals", { signal })
        : [];
      if (signal.aborted) return;
      saved.files = files;
      available(entries);
    }
    fail(false);
    void Promise.all([paths(), load()]).catch((error) => {
      if (signal.aborted) return;
      if (!(error instanceof ApiError))
        logger.warn({ event: "chat.overview_failed", ...errorFields(error) });
      fail(true);
    });
    return () => controller.abort();
  }, [sessionId, revision, files, enabled]);
  return {
    enabled,
    open,
    setOpen,
    visible,
    docked,
    history,
    originals,
    error,
    refresh,
  };
}

const SummaryContext = createContext<ReturnType<typeof useSummary> | null>(
  null,
);
// A collapsed dock can still mount its selected tab alongside a floating file.
const InSummaryPopover = createContext(false);
export function SummaryScope({
  observe,
  sessionId,
  view,
  children,
}: {
  sessionId: string;
  observe: (enabled: boolean) => void;
  view: ChatSlotProps;
  children: ReactNode;
}) {
  const state = useSummary(sessionId, view);
  useEffect(() => {
    if (!state.enabled) return;
    observe(true);
    return () => observe(false);
  }, [state.enabled, observe]);
  return <SummaryContext value={state}>{children}</SummaryContext>;
}

function Entry({ overview, summary, files, started }: Props) {
  const state = useContext(SummaryContext);
  if (!overview || !state || !started) return null;
  const { dock } = overview;
  const { open, setOpen, visible } = state;
  if (state.docked) {
    const collapse = visible?.host === "dock";
    return (
      <Button
        variant="ghost"
        size="icon-sm"
        title={collapse ? "收起摘要" : "会话摘要"}
        aria-label="会话摘要"
        aria-expanded={!!visible}
        disabled={files.editing}
        onClick={() => {
          if (collapse) dock.collapse();
          else if (visible?.activeTabId)
            dock.intents.focusTab(visible.activeTabId);
          else dock.summary();
        }}
      >
        <ListTree size={17} />
      </Button>
    );
  }
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            title="会话摘要"
            aria-label="会话摘要"
          />
        }
      >
        <ListTree size={17} />
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={8}
        className="chat-summary-pop"
        onClick={(e) => {
          if ((e.target as Element).closest("[data-dismiss]")) setOpen(false);
        }}
      >
        <InSummaryPopover value={true}>{summary}</InSummaryPopover>
      </PopoverContent>
    </Popover>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h3>{title}</h3>
      {children}
    </section>
  );
}
function Header({
  sessionBinding,
  messages,
  overview,
  files,
}: Props & { overview: Overview }) {
  const { setOpen } = useContext(SummaryContext)!;
  const inPopover = useContext(InSummaryPopover);
  return (
    <div className="chat-summary-head">
      {inPopover && <PopoverTitle>摘要</PopoverTitle>}
      {sessionBinding && <SessionStatus session={sessionBinding.session} />}
      <div className="ml-auto flex">
        <Button
          size="icon-sm"
          variant="ghost"
          disabled={!messages.length || files.editing || overview.sides.busy}
          title="新建侧边聊天"
          aria-label="新建侧边聊天"
          onClick={async () => {
            if (await overview.sides.create()) setOpen(false);
          }}
        >
          <MessageSquarePlus />
        </Button>
        {inPopover && (
          <Button
            variant="ghost"
            size="icon-sm"
            disabled={files.editing}
            title="固定到右侧"
            aria-label="固定到右侧"
            onClick={() => {
              overview.dock.summary();
            }}
          >
            <PanelRight />
          </Button>
        )}
      </div>
    </div>
  );
}
function Body({
  messages,
  overview,
  sessionId,
  files,
}: Props & { overview: Overview }) {
  const { stream, locate, active } = overview;
  const live = useSyncExternalStore(stream.subscribe, stream.snapshot);
  const { history, originals, error, refresh } = useContext(SummaryContext)!;
  const tasks = new Map(history.runs.map((r) => [r.id, r]));
  for (const run of live)
    if (!tasks.has(run.id)) tasks.set(run.id, overviewRun(run));
  const { outputs, attachments, sources, changes } = summarize(
    messages,
    [...tasks.values()],
    history.outputs,
  );
  // A refreshed overview can include replies read in another tab before
  // this tab has their messages. The trajectory can fetch those turns.
  const messageIds = new Set(messages.map((message) => message.id));
  const show = (id: string, trace = !messageIds.has(id)) => (
    <button
      data-dismiss
      title={trace ? "查看轨迹" : "定位消息"}
      aria-label={trace ? "查看轨迹" : "定位消息"}
      onClick={() => locate(id, trace)}
    >
      <LocateFixed />
    </button>
  );
  return (
    <div className="chat-summary">
      {!!outputs.size && (
        <Group title="输出内容">
          {[...outputs].map(([name, versions]) => (
            <div key={name}>
              {versions.map((file, i) => (
                <div className="chat-summary-row" key={file.url}>
                  {file.preview ? (
                    <button
                      data-dismiss
                      title={name}
                      disabled={files.editing}
                      onClick={() => files.show(file.preview!)}
                    >
                      <FileText />
                      <span>{name}</span>
                      {versions.length > 1 && (
                        <small>v{versions.length - i}</small>
                      )}
                    </button>
                  ) : (
                    <a href={file.url} download={name}>
                      <FileText />
                      <span>{name}</span>
                    </a>
                  )}
                  {file.preview && (
                    <a href={file.url} download={name} aria-label="下载">
                      <Download />
                    </a>
                  )}
                  {show(file.url.split("/")[4])}
                </div>
              ))}
            </div>
          ))}
        </Group>
      )}
      {!!(attachments.size + sources.size) && (
        <Group title="来源">
          {[...attachments].map(([path, { file, message, read }]) => {
            const original =
              originals.includes(path) && originalFile(sessionId, file);
            return (
              <div className="chat-summary-row" key={path}>
                <ChatAttachments files={[file]} sessionId={sessionId} />
                {original && (
                  <button
                    disabled={files.editing}
                    aria-label="预览原始附件"
                    title="预览原始附件"
                    data-dismiss
                    onClick={() => files.show(original)}
                  >
                    <Eye />
                  </button>
                )}
                {originals.includes(path) && (
                  <a
                    href={
                      "/api/chat/sessions/" + sessionId + "/originals/" + path
                    }
                    download={file.name}
                    aria-label="下载原始附件"
                  >
                    <Download />
                  </a>
                )}
                {read && (
                  <button
                    data-dismiss
                    title="查看读取轨迹"
                    onClick={() => locate(read, true)}
                  >
                    <BookOpen />
                  </button>
                )}
                {show(message)}
              </div>
            );
          })}
          {[...sources].map(([key, s]) => (
            <div className="chat-summary-row" key={key}>
              {s.url ? (
                <a href={s.url} title={s.url} target="_blank" rel="noreferrer">
                  <Globe />
                  <span>{s.label}</span>
                  <ArrowUpRight />
                </a>
              ) : (
                <button
                  data-dismiss
                  onClick={() =>
                    s.message && messageIds.has(s.message)
                      ? locate(s.message)
                      : locate(s.run, true)
                  }
                >
                  <BookOpen />
                  <span>{s.label}</span>
                </button>
              )}
              {show(s.run, true)}
            </div>
          ))}
        </Group>
      )}
      {overview.sides.items.length > 0 && (
        <Group title="侧边聊天">
          {overview.sides.items.map((side) => (
            <div key={side.id} className="chat-summary-row">
              <button
                data-dismiss
                disabled={files.editing}
                onClick={() => overview.sides.open(side)}
              >
                <MessageCircle />
                <span>{side.title}</span>
                {side.state === "running" && <small>生成中</small>}
              </button>
              <button
                aria-label="删除侧边聊天"
                disabled={side.state === "running"}
                onClick={() => void overview.sides.remove(side)}
              >
                <Trash2 />
              </button>
            </div>
          ))}
        </Group>
      )}
      {overview.sides.error && <div role="alert">{overview.sides.error}</div>}
      {!!tasks.size && (
        <Group title="后台任务">
          {[...tasks.values()].reverse().map((run) => {
            const { label, count, settled } = run;
            return (
              <div key={run.id} className="chat-summary-row">
                <button
                  data-dismiss
                  title={label}
                  onClick={() => locate(run.id, true)}
                >
                  <Workflow />
                  <span>{label}</span>
                  <small className="ml-auto whitespace-nowrap text-muted">
                    {!!count && settled + "/" + count + " · "}
                    {
                      {
                        running: "运行中",
                        complete: "已完成",
                        failed: "失败",
                        interrupted: "已中断",
                      }[run.state]
                    }
                  </small>
                </button>
                {active === run.id && (
                  <button onClick={overview.stop} aria-label="停止生成">
                    <Square />
                  </button>
                )}
              </div>
            );
          })}
        </Group>
      )}
      {!!changes.length && (
        <Group title="业务变更">
          {changes.map(({ message, label }, i) => (
            <button
              data-dismiss
              key={i}
              onClick={() => locate(message, !messageIds.has(message))}
            >
              <Check />
              <span>{label}</span>
            </button>
          ))}
        </Group>
      )}
      {error ? (
        <button onClick={() => refresh((v) => v + 1)}>重新加载轨迹</button>
      ) : (
        !outputs.size &&
        !attachments.size &&
        !sources.size &&
        !changes.length &&
        !tasks.size &&
        !overview.sides.items.length && (
          <span className="text-muted">暂无会话记录</span>
        )
      )}
    </div>
  );
}
export const summaryPlugin = {
  name: "chat-summary",
  inject: ["slots"],
  apply(ctx: Context) {
    ctx.slots.register(
      { name: "chat.tab", id: "summary", order: 10 },
      ({ tab, summary }: TabProps) => (tab.kind === "guide" ? summary : null),
    );
    ctx.slots.register(
      { name: "chat.toolbar", id: "overview", order: 20 },
      Entry,
    );
    ctx.slots.register(
      { name: "chat.summary", id: "overview", order: 10 },
      (props: Props) =>
        props.overview ? (
          <>
            <Header {...props} overview={props.overview} />
            <Body {...props} overview={props.overview} />
          </>
        ) : null,
    );
  },
};
