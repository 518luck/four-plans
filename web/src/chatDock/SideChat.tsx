import PlanProposalCard from "../PlanProposalCard";
import {
  useEffect,
  useRef,
  useState,
  useCallback,
  useLayoutEffect,
  useSyncExternalStore,
} from "react";
import { createSnapshotStore } from "@deepseek-ai/dsh-client-store";
import { ArrowUp, Square, CornerDownRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import {
  decidePlanProposal,
  deleteAiChatSession,
  getAiChatSession,
  request,
} from "../api";
import {
  followRun,
  restoreChatRun,
  startRun,
  stopRun,
  markSeen,
} from "../chatRuns";
import type { UploadHost } from "./upload";
import { watchClient, watchRuns } from "../chatPlugins/observe";
import type { ChatRun, SideChat } from "../../../shared/chatRuns";
import type { AiChatMessage } from "../../../shared/contracts";
import ChatMarkdown from "../ChatMarkdown";
import type { ChatDock } from "./dock";
import { clearSidebarLayout } from "@deepseek-ai/dsh-client-ui-sidebar-right/src/client/persistence.ts";

export function useSideChats(parent: string, dock: ChatDock, host: UploadHost) {
  const path = "/api/chat/sessions/" + parent + "/branches";
  // Keep drafts scoped to this chat page, independent of DockKit tab lifetimes.
  const [drafts] = useState(() =>
    createSnapshotStore<Record<string, string>>({}),
  );
  // A tab owns its subscription. The page owns a send until admission.
  const [admissions] = useState(
    () =>
      new Map<
        string,
        {
          requestId: string;
          draft: string;
          controller: AbortController;
          pending?: ReturnType<typeof startRun>;
        }
      >(),
  );
  useEffect(
    () => () => {
      for (const entry of admissions.values()) entry.controller.abort();
      admissions.clear();
    },
    [admissions],
  );
  const [items, set] = useState<SideChat[]>([]);
  const [error, fail] = useState("");
  const [busy, working] = useState(false);
  const version = useRef(0);
  const current = useRef<typeof dock.store | null>(dock.store);
  useLayoutEffect(() => {
    current.current = dock.store;
    return () => {
      current.current = null;
    };
  }, [dock.store]);
  const refresh = useCallback(async () => {
    if (!parent || current.current !== dock.store) return;
    const n = ++version.current;
    try {
      const list = await request<SideChat[]>(path);
      if (version.current === n) {
        set(list);
        fail("");
      }
    } catch (e) {
      if (n === version.current) fail((e as Error).message);
    }
  }, [path, parent, dock.store]);
  useLayoutEffect(() => {
    set([]);
    fail("");
    working(false);
    void refresh();
    return () => {
      version.current++;
    };
  }, [refresh]);
  useEffect(() => {
    if (!parent) return;
    const update = () => {
      if (!document.hidden) void refresh();
    };
    const stop = watchClient(host, (ctx) =>
      watchRuns(ctx, update, (notice) => {
        if (notice.type === "state" && notice.side) update();
      }),
    );
    document.addEventListener("visibilitychange", update);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", update);
    };
  }, [parent, host, refresh]);
  const open = (s: SideChat) => dock.open("side", s.title, s.id);
  const create = async (messageId?: string) => {
    if (!parent || busy) return;
    working(true);
    fail("");
    const here = dock.store;
    try {
      const side = await request<SideChat>(path, {
        method: "POST",
        body: JSON.stringify({ messageId }),
      });
      if (current.current !== here) return;
      version.current++;
      set((old) => [side, ...old.filter((s) => s.id !== side.id)]);
      open(side);
      return true;
    } catch (e) {
      if (current.current === here)
        toast.add({
          type: "error",
          title: (e as Error).message,
          timeout: 6500,
        });
    } finally {
      if (current.current === here) working(false);
    }
  };
  async function remove(side: SideChat) {
    if (!window.confirm("删除这段侧边聊天及其文件？主会话会保留。")) return;
    try {
      await deleteAiChatSession(side.id);
      admissions.get(side.id)?.controller.abort();
      admissions.delete(side.id);
      drafts.update((values) => {
        delete values[side.id];
      });
      clearSidebarLayout(side.id);
      if (current.current !== dock.store) return;
      for (const tab of Object.values(dock.surface.layout.tabs))
        if (tab.kind === "side" && tab.contentId === side.id)
          dock.intents.closeTab(tab.id);
      void refresh();
    } catch (e) {
      toast.add({ type: "error", title: (e as Error).message, timeout: 6500 });
    }
  }
  return {
    create,
    items,
    busy,
    open,
    remove,
    error,
    drafts,
    admissions,
    host,
  };
}
export type Sides = ReturnType<typeof useSideChats>;
export function SideThread({
  side,
  sides: { drafts, admissions, host },
  locate,
  onReloadBoard,
}: {
  side: SideChat;
  sides: Pick<Sides, "drafts" | "admissions" | "host">;
  locate: () => void;
  onReloadBoard: () => void;
}) {
  const [messages, set] = useState<AiChatMessage[]>([]);
  const id = side.id;
  const draft = useSyncExternalStore(
    drafts.subscribe,
    () => drafts.getSnapshot()[id] ?? "",
  );
  function write(text: string) {
    drafts.update((values) => {
      if (text) values[id] = text;
      else delete values[id];
    });
  }
  function accepted(requestId: string) {
    const entry = admissions.get(id);
    if (entry?.requestId !== requestId) return;
    admissions.delete(id);
    if (drafts.getSnapshot()[id] === entry.draft) write("");
  }
  const [pending, show] = useState<{
    question: string;
    answer: string;
    id: string;
  } | null>(null);
  const [error, fail] = useState("");
  const [loading, load] = useState(true);
  const [busy, work] = useState(false);
  const [disconnected, reconnect] = useState(false);
  const [tool, activity] = useState("");
  const [saving, save] = useState(false);
  async function decide(message: string, decision: "apply" | "cancel") {
    save(true);
    fail("");
    try {
      const proposal = await decidePlanProposal(message, decision);
      set((all) =>
        all.map((item) => (item.id === message ? { ...item, proposal } : item)),
      );
      if (proposal.state === "applied") onReloadBoard();
    } catch (e) {
      toast.add({ type: "error", title: (e as Error).message, timeout: 6500 });
    } finally {
      save(false);
    }
  }
  const [retry, retryLoad] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
  const textarea = useRef<HTMLTextAreaElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  const atEnd = useRef(true);
  useLayoutEffect(() => {
    const el = scroll.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [pending, messages]);
  async function history(signal: AbortSignal) {
    const detail = await getAiChatSession(id);
    if (!signal.aborted) set(detail.messages.slice(side.inherited));
  }
  async function follow(job: ChatRun, question: string, signal: AbortSignal) {
    const run = job.id;
    reconnect(false);
    activity("");
    show({ question, answer: "", id: run });
    const end = await followRun(
      host,
      job,
      signal,
      (answer) => show((p) => p && { ...p, answer }),
      (frame) => {
        const record =
          "records" in frame
            ? frame.records.at(-1)
            : "record" in frame
              ? frame.record
              : undefined;
        if (record?.kind === "tool")
          activity(record.state === "running" ? (record.toolName ?? "") : "");
      },
      reconnect,
    );
    signal.throwIfAborted();
    if (end.type === "partial") {
      const p = end.progress;
      show({ question, answer: p.reply ?? "", id: run });
      fail(p.state === "interrupted" ? "已停止生成" : p.error || "生成失败");
    } else {
      if (end.effects?.createdPlanId || end.effects?.createdPlanTagId)
        onReloadBoard();
      await history(signal);
      if (!signal.aborted) show(null);
    }
    if (!signal.aborted) await markSeen(run);
  }
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const { signal } = controller;
    async function restore() {
      load(true);
      fail("");
      show(null);
      const admission = admissions.get(id);
      const failure = await admission?.pending?.then(
        () => undefined,
        (error: Error) => error,
      );
      signal.throwIfAborted();
      const { job: run, loaded, follow: resume } = await restoreChatRun(id);
      if (signal.aborted) return;
      set(loaded.messages.slice(side.inherited));
      load(false);
      if (
        admission &&
        (run?.id === admission.requestId ||
          loaded.messages.some((m) => m.id === admission.requestId))
      )
        accepted(admission.requestId);
      else if (failure) fail(failure.message);
      if (run && resume) {
        work(true);
        await follow(run, run.content, signal);
      } else if (
        run &&
        (run.state === "failed" || run.state === "interrupted")
      ) {
        show({ question: run.content, answer: run.reply, id: run.id });
        fail(run.error || "生成已中断");
      }
    }
    void restore()
      .catch((e) => {
        if (!signal.aborted) fail(e.message);
      })
      .finally(() => {
        if (!signal.aborted) {
          load(false);
          work(false);
        }
      });
    return () => controller.abort();
  }, [id, retry]);
  // A second window may start this thread while it is open here.
  useEffect(() => {
    if (
      side.state === "running" &&
      !busy &&
      !loading &&
      !admissions.get(id)?.pending
    )
      retryLoad((value) => value + 1);
  }, [side.state]);
  async function submit() {
    const signal = lifetime.current?.signal;
    const question = draft.trim();
    if (
      !signal ||
      signal.aborted ||
      !question ||
      busy ||
      saving ||
      loading ||
      admissions.get(id)?.pending
    )
      return;
    atEnd.current = true;
    show(null);
    work(true);
    fail("");
    const previous = admissions.get(id);
    const requestId =
      previous?.draft === draft
        ? previous.requestId
        : crypto.randomUUID().replaceAll("-", "");
    const controller = new AbortController();
    const pending = startRun(
      { space: "chat", sessionId: id, requestId, content: question },
      controller.signal,
    );
    admissions.set(id, { draft, requestId, controller, pending });
    try {
      const job = await pending;
      accepted(job.id);
      signal.throwIfAborted();
      await follow(job, question, signal);
    } catch (e) {
      if (!signal.aborted)
        toast.add({
          type: "error",
          title: (e as Error).message,
          timeout: 6500,
        });
    } finally {
      const entry = admissions.get(id);
      if (entry?.pending === pending) delete entry.pending;
      if (!signal.aborted) work(false);
    }
  }
  return (
    <div className="side-thread">
      <button className="side-origin" onClick={locate}>
        <CornerDownRight size={14} />
        回到分支起点
      </button>
      <div
        ref={scroll}
        className="side-log"
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.clientHeight - el.scrollTop < 40;
        }}
      >
        {messages.map((m) =>
          m.role === "user" ? (
            <p key={m.id}>{m.content}</p>
          ) : (
            <div key={m.id}>
              <ChatMarkdown prose text={m.content} />
              {m.proposal && (
                <PlanProposalCard
                  proposal={m.proposal}
                  disabled={busy || saving}
                  onRevise={() => {
                    if (!draft) write("请调整以上方案，");
                    textarea.current?.focus();
                  }}
                  onDecide={(value) => void decide(m.id, value)}
                />
              )}
            </div>
          ),
        )}
        {pending && (
          <>
            <p>{pending.question}</p>
            {busy && (disconnected || tool) && (
              <small role="status">
                {disconnected ? "正在重新连接…" : "正在调用 " + tool}
              </small>
            )}
            <ChatMarkdown
              prose
              text={pending.answer || (busy ? "正在生成…" : "")}
              streaming={busy}
            />
          </>
        )}
        {error && (
          <div role="alert">
            {error}{" "}
            <button disabled={busy} onClick={() => retryLoad((v) => v + 1)}>
              重新加载
            </button>
          </div>
        )}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <textarea
          ref={textarea}
          aria-label="侧边聊天内容"
          value={draft}
          rows={2}
          maxLength={4000}
          placeholder="在侧边聊天中提问"
          onChange={(e) => write(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              void submit();
            }
          }}
        />
        {busy ? (
          <Button
            type="button"
            size="icon-sm"
            disabled={!pending}
            aria-label="停止侧边聊天"
            onClick={() =>
              pending &&
              void stopRun(pending.id).catch((e) =>
                toast.add({
                  type: "error",
                  title: e.message,
                  timeout: 6500,
                }),
              )
            }
          >
            <Square />
          </Button>
        ) : (
          <Button
            type="submit"
            size="icon-sm"
            disabled={loading || saving || !draft.trim()}
            aria-label="发送侧边消息"
          >
            <ArrowUp />
          </Button>
        )}
      </form>
    </div>
  );
}
