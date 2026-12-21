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
import {
  decidePlanProposal,
  deleteAiChatSession,
  getAiChatSession,
  request,
} from "../api";
import {
  followRun,
  sessionRun,
  startRun,
  stopRun,
  markSeen,
} from "../chatRuns";
import type { SideChat } from "../../../shared/chatRuns";
import type { AiChatMessage } from "../../../shared/contracts";
import ChatMarkdown from "../ChatMarkdown";
import type { ChatDock } from "./dock";
import { clearSidebarLayout } from "@deepseek-ai/dsh-client-ui-sidebar-right/src/client/persistence.ts";

export function useSideChats(parent: string, dock: ChatDock) {
  const path = "/api/chat/sessions/" + parent + "/branches";
  // Keep drafts scoped to this chat page, independent of DockKit tab lifetimes.
  const [drafts] = useState(() =>
    createSnapshotStore<Record<string, string>>({}),
  );
  const [items, set] = useState<SideChat[]>([]);
  const [error, fail] = useState("");
  const [busy, working] = useState(false);
  const version = useRef(0);
  const refresh = useCallback(async () => {
    if (!parent) return;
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
  }, [path, parent]);
  useLayoutEffect(() => {
    set([]);
    fail("");
    working(false);
    void refresh();
    return () => {
      version.current++;
    };
  }, [refresh]);
  const running = items.some((s) => s.state === "running");
  useEffect(() => {
    function update() {
      if (!document.hidden) void refresh();
    }
    const timer = running ? window.setInterval(update, 4500) : undefined;
    document.addEventListener("visibilitychange", update);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", update);
    };
  }, [running, refresh]);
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
      if (current.current === here) fail((e as Error).message);
    } finally {
      if (current.current === here) working(false);
    }
  };
  const current = useRef<typeof dock.store | null>(dock.store);
  useLayoutEffect(() => {
    current.current = dock.store;
    return () => {
      current.current = null;
    };
  }, [dock.store]);
  async function remove(side: SideChat) {
    if (!window.confirm("删除这段侧边聊天及其文件？主会话会保留。")) return;
    try {
      await deleteAiChatSession(side.id);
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
      fail((e as Error).message);
    }
  }
  return { create, items, busy, open, remove, refresh, error, drafts };
}
export type Sides = ReturnType<typeof useSideChats>;
export function SideThread({
  side,
  drafts,
  refresh,
  locate,
  onReloadBoard,
}: {
  side: SideChat;
  drafts: Sides["drafts"];
  refresh: Sides["refresh"];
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
      fail((e as Error).message);
    } finally {
      save(false);
    }
  }
  const [retry, retryLoad] = useState(0);
  const scroll = useRef<HTMLDivElement>(null);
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
  async function follow(run: string, question: string, signal: AbortSignal) {
    reconnect(false);
    activity("");
    show({ question, answer: "", id: run });
    const end = await followRun(
      run,
      signal,
      (part) => show((p) => p && { ...p, answer: p.answer + part }),
      (frame) => {
        if ("record" in frame && frame.record.kind === "tool")
          activity(
            frame.record.state === "running"
              ? (frame.record.toolName ?? "")
              : "",
          );
      },
      reconnect,
    );
    signal.throwIfAborted();
    if (end.type === "partial") {
      const p = end.progress;
      show({ question, answer: p.reply ?? "", id: run });
      fail(p.state === "interrupted" ? "已停止生成" : p.error || "生成失败");
    } else {
      if (
        end.type === "done" &&
        (end.result.createdPlanId || end.result.createdPlanTagId)
      )
        onReloadBoard();
      await history(signal);
      if (!signal.aborted) show(null);
    }
    if (!signal.aborted) {
      await markSeen(run);
      void refresh();
    }
  }
  useEffect(() => {
    const controller = new AbortController();
    lifetime.current = controller;
    const { signal } = controller;
    async function restore() {
      load(true);
      fail("");
      show(null);
      const run = await sessionRun(id);
      await history(signal);
      if (signal.aborted) return;
      load(false);
      if (run?.state === "running") {
        work(true);
        await follow(run.id, run.content, signal);
      } else if (run && run.state !== "complete") {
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
  async function submit() {
    const signal = lifetime.current?.signal;
    const question = draft.trim();
    if (!signal || signal.aborted || !question || busy || saving || loading)
      return;
    atEnd.current = true;
    show(null);
    work(true);
    fail("");
    const requestId = crypto.randomUUID().replaceAll("-", "");
    try {
      const job = await startRun(
        { space: "chat", sessionId: id, requestId, content: question },
        signal,
      );
      signal.throwIfAborted();
      if (drafts.getSnapshot()[id] === draft) write("");
      void refresh();
      await follow(job.id, question, signal);
    } catch (e) {
      if (!signal.aborted) fail((e as Error).message);
    } finally {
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
              <ChatMarkdown text={m.content} />
              {m.proposal && (
                <PlanProposalCard
                  proposal={m.proposal}
                  disabled={busy || saving}
                  onRevise={() => write("请调整以上方案，")}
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
              pending && void stopRun(pending.id).catch((e) => fail(e.message))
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
