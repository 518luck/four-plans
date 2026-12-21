import { originalFile } from "../chatFiles/artifacts";
import {
  useEffect,
  useState,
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
import type { ChatSlotProps } from "../chatPlugins/host";
import { overviewRun, type OverviewPage } from "../../../shared/chatOverview";
import type { TraceStream } from "../trajectory/stream";
import type { ChatDock } from "./dock";
import { ChatAttachments } from "../ChatAttachments";
import { request } from "../api";
import { summarize } from "./aggregate";
export type Overview = {
  sides: import("./SideChat").Sides;
  dock: ChatDock;
  stream: TraceStream;
  locate: (id: string, trajectory?: boolean) => void;
  active?: string;
  onReloadBoard: () => void;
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
function Entry({ overview, summary, files, sessionBinding, messages }: Props) {
  const [open, set] = useState(false);
  if (!overview) return null;
  const { dock } = overview;
  return (
    <Popover open={open} onOpenChange={set}>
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
          if ((e.target as Element).closest("[data-dismiss]")) set(false);
        }}
      >
        <div className="chat-summary-head">
          <PopoverTitle>摘要</PopoverTitle>
          {sessionBinding && <SessionStatus session={sessionBinding.session} />}
          <div className="flex">
            <Button
              size="icon-sm"
              variant="ghost"
              disabled={
                !messages.length || files.editing || overview.sides.busy
              }
              title="新建侧边聊天"
              aria-label="新建侧边聊天"
              onClick={async () => {
                if (await overview.sides.create()) set(false);
              }}
            >
              <MessageSquarePlus />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={files.editing}
              title="固定到右侧"
              aria-label="固定到右侧"
              onClick={() => {
                set(false);
                dock.summary();
              }}
            >
              <PanelRight />
            </Button>
          </div>
        </div>
        {summary}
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
function Body({
  messages,
  overview,
  sessionId,
  files,
}: Props & { overview: Overview }) {
  const { stream, locate, active } = overview;
  const live = useSyncExternalStore(stream.subscribe, stream.snapshot);
  const [originals, available] = useState<string[]>([]);
  const [history, set] = useState<OverviewPage>({
    runs: [],
    outputs: [],
    nextCursor: null,
  });
  const [error, fail] = useState(false);
  const [retry, refresh] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    if (messages.some((m) => m.attachments?.length))
      void request<string[]>("/api/chat/sessions/" + sessionId + "/originals", {
        signal: controller.signal,
      })
        .then(available)
        .catch(() => {
          if (!controller.signal.aborted) fail(true);
        });
    async function load() {
      fail(false);
      let cursor: string | null = null;
      const collected: OverviewPage = {
        runs: [],
        outputs: [],
        nextCursor: null,
      };
      do {
        const page: OverviewPage = await request(
          "/api/chat/sessions/" +
            sessionId +
            "/overview" +
            (cursor ? "?before=" + encodeURIComponent(cursor) : ""),
          { signal: controller.signal },
        );
        if (controller.signal.aborted) return;
        collected.runs.unshift(...page.runs);
        collected.outputs.unshift(...page.outputs);
        cursor = page.nextCursor;
      } while (cursor);
      set(collected);
    }
    void load().catch(() => {
      if (!controller.signal.aborted) fail(true);
    });
    return () => controller.abort();
  }, [sessionId, retry, messages.length, active]);
  const tasks = new Map(history.runs.map((r) => [r.id, r]));
  for (const run of live)
    if (!tasks.has(run.id)) tasks.set(run.id, overviewRun(run));
  const { outputs, attachments, sources, changes } = summarize(
    messages,
    [...tasks.values()],
    history.outputs,
  );
  const show = (id: string, trace = false) => (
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
                  <a href={file.url} download={name} aria-label="下载">
                    <Download />
                  </a>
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
                  onClick={() => locate(s.message ?? s.run, !s.message)}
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
            <button data-dismiss key={i} onClick={() => locate(message)}>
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
      { name: "chat.toolbar", id: "overview", order: 20 },
      Entry,
    );
    ctx.slots.register(
      { name: "chat.summary", id: "overview", order: 10 },
      (props: Props) =>
        props.overview ? <Body {...props} overview={props.overview} /> : null,
    );
  },
};
