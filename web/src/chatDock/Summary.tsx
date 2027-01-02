import { errorFields, logger } from "../../../shared/logger.ts";
import { originalFile } from "../chatFiles/artifacts";
import {
  useCallback,
  createContext,
  useContext,
  useEffect,
  useId,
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
  Square,
  Workflow,
  Download,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import type { Context } from "@deepseek-ai/cordis";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import type { ChatSlotProps, TabProps } from "../chatPlugins/host";
import { overviewRun, type OverviewPage } from "../../../shared/chatOverview";
import type { TraceStream } from "../trajectory/stream";
import { visibleSummary, type ChatDock } from "./dock";
import { ChatAttachments } from "../ChatAttachments";
import { ApiError, request } from "../api";
import { summarize } from "./aggregate";
import type { ChatDocSummary } from "../../../shared/chatDocs";
import { mergeDocList } from "../chatDocs/plugin";

const emptyDocs: ChatDocSummary[] = [];
const emptyDocsSnapshot = () => emptyDocs;
const noDocsSubscribe = () => () => {};
const emptyLive: ReturnType<TraceStream["snapshot"]> = [];
const emptyLiveSnapshot = () => emptyLive;
const noLiveSubscribe = () => () => {};

function collectSummary(
  messages: ChatSlotProps["messages"],
  history: OverviewPage,
  live: ReturnType<TraceStream["snapshot"]>,
) {
  const tasks = new Map(history.runs.map((r) => [r.id, r]));
  for (const run of live)
    if (!tasks.has(run.id)) tasks.set(run.id, overviewRun(run));
  return {
    tasks,
    ...summarize(messages, [...tasks.values()], history.outputs),
  };
}

export type Overview = {
  assistant?: string;
  sides: import("./SideChat").Sides;
  dock: ChatDock;
  stream: TraceStream;
  locate: (id: string, trajectory?: boolean) => void;
  active?: string;
  failedId?: string;
  onReloadBoard: () => void;
  stop: () => void;
  /** Container for the toolbar buttons while the dock's strip is shown. */
  dockChrome?: (node: HTMLElement | null) => void;
  /** Desktop side-by-side layout: the toolbar is hosted in the dock's strip. */
  toolbarOverDock?: boolean;
  /** Keep the dock mounted while its width animates closed. */
  dockClosing?: boolean;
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
type Presentation = "docked" | "overlay";
type SummaryState = ReturnType<typeof useSummary> & {
  panelId: string;
  toggle: { current: HTMLButtonElement | null };
};
function useSummary(
  sessionId: string,
  { overview, messages, trajectory }: ChatSlotProps,
) {
  const [open, setOpen] = useState(false);
  const wide = useMediaQuery("(min-width: 1280px)", { noSsr: true });
  // Like DSH's Session panel, the summary sits beside the chat when there is
  // room and falls back to an overlay elsewhere. The trajectory view has no
  // chat column to reserve, so its entry stays unavailable while expanded.
  const canShow = !trajectory;
  const presentation: Presentation = wide ? "docked" : "overlay";
  const layout = overview?.dock.surface.layout;
  const visible = layout && visibleSummary(layout);
  const docked = !!visible || !!layout?.expanded;
  const enabled = !!sessionId && (!!visible || (canShow && open && !docked));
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
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [error, fail] = useState(false);
  const [retry, refresh] = useState(0);
  const docIndex = overview?.dock.docIndex;
  const docs = useSyncExternalStore(
    docIndex?.subscribe ?? noDocsSubscribe,
    docIndex?.getSnapshot ?? emptyDocsSnapshot,
  );
  const [docsRetry, setDocsRetry] = useState(0);
  const [docsFailed, setDocsFailed] = useState(false);
  const [docsLoaded, setDocsLoaded] = useState(false);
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
    if (!docIndex || !enabled) return;
    const controller = new AbortController();
    setDocsFailed(false);
    setDocsLoaded(false);
    void request<ChatDocSummary[]>(
      "/api/chat/sessions/" + encodeURIComponent(sessionId) + "/docs",
      { signal: controller.signal },
    ).then(
      (rows) => {
        if (controller.signal.aborted) return;
        // A list read can finish after a rename, autosave or creation in another pane.
        if (Array.isArray(rows))
          docIndex.set(mergeDocList(docIndex.getSnapshot(), rows));
        setDocsLoaded(true);
      },
      (e) => {
        if (controller.signal.aborted) return;
        setDocsFailed(true);
        setDocsLoaded(true);
        const id = toast.add({
          type: "error",
          title: e instanceof ApiError ? e.message : "文档列表读取失败",
          actionProps: {
            children: "重试",
            onClick: () => {
              toast.close(id);
              setDocsRetry((n) => n + 1);
            },
          },
          timeout: 6500,
        });
      },
    );
    return () => controller.abort();
  }, [sessionId, docIndex, docsRetry, enabled]);
  useEffect(() => {
    if (!enabled) return;
    if (cache.current.sessionId !== sessionId) cache.current = { sessionId };
    const saved = cache.current;
    if (saved.revision === revision && saved.files === files) {
      setHistoryLoaded(true);
      return;
    }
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
    setHistoryLoaded(false);
    void Promise.all([paths(), load()])
      .then(() => {
        if (!signal.aborted) setHistoryLoaded(true);
      })
      .catch((error) => {
        if (signal.aborted) return;
        setHistoryLoaded(true);
        if (!(error instanceof ApiError))
          logger.warn({ event: "chat.overview_failed", ...errorFields(error) });
        fail(true);
      });
    return () => controller.abort();
  }, [sessionId, revision, files, enabled]);
  const stream = overview?.stream;
  const live = useSyncExternalStore(
    stream?.subscribe ?? noLiveSubscribe,
    stream?.snapshot ?? emptyLiveSnapshot,
  );
  const content = collectSummary(messages, history, live);
  const hasContent =
    content.tasks.size +
      content.outputs.size +
      content.attachments.size +
      content.sources.size +
      content.changes.length +
      docs.length +
      (overview?.sides?.items?.length ?? 0) >
    0;
  const empty =
    historyLoaded && docsLoaded && !hasContent && !error && !docsFailed;
  useEffect(() => {
    if (empty) setOpen(false);
  }, [empty]);
  return {
    enabled,
    open,
    setOpen,
    visible,
    docked,
    canShow,
    presentation,
    history,
    originals,
    error,
    refresh,
    docs,
    docsFailed,
    empty,
  };
}

const SummaryContext = createContext<SummaryState | null>(null);
// The same summary renders in the docked tab and in the chat aside. Only the
// aside shows the panel title; the dock already names it in the tab strip.
const InSummaryAside = createContext(false);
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
  const panelId = useId();
  const toggle = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!state.enabled) return;
    observe(true);
    return () => observe(false);
  }, [state.enabled, observe]);
  return (
    <SummaryContext value={{ ...state, panelId, toggle }}>
      {children}
    </SummaryContext>
  );
}

function Entry({ overview, files, started }: Props) {
  const state = useContext(SummaryContext);
  if (!overview || !state || !started || state.empty) return null;
  const { dock } = overview;
  const { open, setOpen, visible, canShow, panelId, toggle } = state;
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
    <Button
      ref={toggle}
      variant="ghost"
      size="icon-sm"
      data-summary-toggle=""
      title={
        canShow
          ? open
            ? "收起摘要"
            : "会话摘要"
          : "轨迹视图下不可查看会话摘要"
      }
      aria-label="会话摘要"
      aria-expanded={canShow && open}
      aria-controls={canShow && open ? panelId : undefined}
      disabled={files.editing || !canShow}
      onClick={() => setOpen(!open)}
    >
      <ListTree size={17} />
    </Button>
  );
}

// Matches the slide and the content transition in dock.css.
const MOTION_MS = 200;

function Side({ summary, overview, started }: ChatSlotProps) {
  const state = useContext(SummaryContext);
  const panel = useRef<HTMLElement>(null);
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)", {
    noSsr: true,
  });
  const eligible =
    !!state &&
    state.canShow &&
    !state.docked &&
    !state.empty &&
    !!overview &&
    !!started;
  const open = eligible && !!state?.open;
  // Keep the card mounted while it slides out; contextual hides (the dock
  // opening or the trajectory view) take effect at once.
  const [phase, setPhase] = useState<"hidden" | "open" | "closing">(
    open ? "open" : "hidden",
  );
  const [motion, setMotion] = useState<"enter" | "exit" | null>(
    open && !reduce ? "enter" : null,
  );
  if (!eligible) {
    if (phase !== "hidden" || motion !== null) {
      setPhase("hidden");
      setMotion(null);
    }
  } else if (open) {
    if (phase !== "open") {
      setPhase("open");
      setMotion(reduce ? null : "enter");
    } else if (motion === "exit") {
      setMotion(reduce ? null : "enter");
    }
  } else if (phase === "open") {
    if (reduce) {
      setPhase("hidden");
      setMotion(null);
    } else {
      setPhase("closing");
      setMotion("exit");
    }
  } else if (phase === "closing" && reduce) {
    setPhase("hidden");
    setMotion(null);
  }
  const finish = useCallback(() => {
    setPhase((current) => (current === "closing" ? "hidden" : current));
    setMotion((current) => (current === "exit" ? null : current));
  }, []);
  useEffect(() => {
    if (motion !== "enter") return;
    const timer = window.setTimeout(
      () => setMotion((current) => (current === "enter" ? null : current)),
      MOTION_MS + 40,
    );
    return () => window.clearTimeout(timer);
  }, [motion]);
  useEffect(() => {
    if (phase !== "closing") return;
    const timer = window.setTimeout(finish, MOTION_MS + 40);
    return () => window.clearTimeout(timer);
  }, [phase, finish]);
  const overlay = state?.presentation === "overlay";
  const setOpen = state?.setOpen;
  const toggle = state?.toggle;
  useEffect(() => {
    if (!open || !overlay || !setOpen) return;
    function inPopup(target: EventTarget | null) {
      return (
        target instanceof Element &&
        target.closest(
          "[role='menu'], [data-slot='dialog-content'], [data-slot='dialog-overlay']",
        )
      );
    }
    function onPointerDown({ target }: PointerEvent) {
      if (
        inPopup(target) ||
        (target instanceof Node && panel.current?.contains(target)) ||
        (target instanceof Element && target.closest("[data-summary-toggle]"))
      )
        return;
      setOpen!(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (
        event.key !== "Escape" ||
        event.defaultPrevented ||
        inPopup(event.target)
      )
        return;
      const focused = panel.current?.contains(document.activeElement) === true;
      setOpen!(false);
      if (focused) toggle?.current?.focus();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open, overlay, setOpen, toggle]);
  if (phase === "hidden" || !state) return null;
  const closing = phase === "closing";
  return (
    <aside
      ref={panel}
      id={state.panelId}
      className="chat-summary-aside"
      aria-label="会话摘要"
      aria-hidden={closing || undefined}
      data-presentation={state.presentation}
      data-state={closing ? "closing" : "open"}
      data-motion={motion ?? undefined}
      inert={closing}
      onAnimationEnd={(event) => {
        if (closing && event.target === event.currentTarget) finish();
      }}
    >
      <InSummaryAside value={true}>{summary}</InSummaryAside>
    </aside>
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
  const inAside = useContext(InSummaryAside);
  return (
    <div className="chat-summary-head">
      {inAside && <h2 className="chat-summary-title">摘要</h2>}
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
  const {
    history,
    originals,
    error,
    refresh,
    setOpen,
    presentation,
    docs,
    docsFailed,
  } = useContext(SummaryContext)!;
  const inAside = useContext(InSummaryAside);
  // On phones the card overlays the chat; close it so the located message and
  // its landing highlight are visible.
  const go = (id: string, trace?: boolean) => {
    if (inAside && presentation === "overlay") setOpen(false);
    locate(id, trace);
  };
  const { tasks, outputs, attachments, sources, changes } = collectSummary(
    messages,
    history,
    live,
  );
  // A refreshed overview can include replies read in another tab before
  // this tab has their messages. The trajectory can fetch those turns.
  const messageIds = new Set(messages.map((message) => message.id));
  const show = (id: string, trace = !messageIds.has(id)) => (
    <button
      data-dismiss
      title={trace ? "查看轨迹" : "定位消息"}
      aria-label={trace ? "查看轨迹" : "定位消息"}
      onClick={() => go(id, trace)}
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
      {!!docs.length && (
        <Group title="文档">
          {docs.map((doc) => (
            <div className="chat-summary-row" key={doc.id}>
              <button
                data-dismiss
                title={doc.title || "未命名"}
                disabled={files.editing}
                onClick={() => overview.dock.openDoc(doc)}
              >
                <FileText />
                <span>{doc.title || "未命名"}</span>
              </button>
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
                    onClick={() => go(read, true)}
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
                      ? go(s.message)
                      : go(s.run, true)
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
                  onClick={() => go(run.id, true)}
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
              onClick={() => go(message, !messageIds.has(message))}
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
        !docs.length &&
        !docsFailed &&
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
      { name: "chat.panels", id: "summary-aside", order: 20 },
      Side,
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
