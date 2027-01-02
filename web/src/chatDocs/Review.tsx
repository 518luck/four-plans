import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Comment, Thread } from "@open-agent-artifacts/client/core";
import {
  CommentsPanel,
  bodyToDraft,
  collectSuggestions,
  mentionedAgents,
  selectionToAnchor,
  setCommentThreads,
  threadRange,
  type CommentAnchor,
  type Editor,
  type SuggestionInfo,
} from "@open-agent-artifacts/editor";
import {
  Check,
  ChevronDown,
  ListFilter,
  MessageCircle,
  MessageCirclePlus,
  Search,
  TextCursorInput,
  X,
} from "lucide-react";
import type * as Y from "yjs";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "@/components/ui/toast";
import { errorFields, logger } from "../../../shared/logger.ts";
import { ApiError } from "../api";
import { askDoc, askRange } from "./ask";
import type { Mode } from "./ModeSwitcher";
import { appendReply, commentClient } from "./reviewComments";
import { owner, resolveSuggestion, startSuggesting } from "./reviewSuggestions";
import "./review.css";

type Props = {
  editor: Editor | null;
  ydoc: Y.Doc;
  field?: string;
  mode: Mode;
  anchor: CommentAnchor | null;
  onClearAnchor: () => void;
  openThreads: string[];
  url: string;
  assistant: string;
};

const me = { user: owner, workspaces: [] };

function Suggestion({
  editor,
  suggestion,
  active,
}: {
  editor: Editor;
  suggestion: SuggestionInfo;
  active: boolean;
}) {
  const { id, deleted, inserted, pos } = suggestion;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (active) ref.current?.scrollIntoView({ block: "nearest" });
  }, [active]);
  function locate() {
    const { node } = editor.view.domAtPos(pos);
    (node instanceof Element ? node : node.parentElement)?.scrollIntoView({
      block: "center",
    });
  }
  return (
    <div className="doc-revision" data-active={active} ref={ref}>
      <button type="button" onClick={locate} title="定位到正文">
        <span>{suggestion.author?.name ?? owner.name}</span>
        {deleted && <del>{deleted}</del>}
        {inserted && <ins>{inserted}</ins>}
      </button>
      <button
        type="button"
        title="接受建议"
        aria-label="接受建议"
        onClick={() => resolveSuggestion(editor, id, true)}
      >
        <Check />
      </button>
      <button
        type="button"
        title="拒绝建议"
        aria-label="拒绝建议"
        onClick={() => resolveSuggestion(editor, id, false)}
      >
        <X />
      </button>
    </div>
  );
}

export default function Review({
  editor,
  ydoc,
  field = "default",
  mode,
  anchor,
  onClearAnchor,
  openThreads,
  url,
  assistant,
}: Props) {
  const store = ydoc.getMap<Thread>("comments:" + field);
  const [threads, setThreads] = useState(() => [...store.values()]);
  const [active, setActive] = useState<string | null>(null);
  const [draft, setDraft] = useState<CommentAnchor | null>(null);
  const [loose, setLoose] = useState(false);
  const [panel, setPanel] = useState<"comments" | "suggestions" | null>(null);
  const [version, setVersion] = useState(0);
  const [search, setSearch] = useState<string | null>(null);
  const [filter, setFilter] = useState("all");
  const [mentions, setMentions] = useState<Comment[]>([]);
  const mention = mentions[0];
  const [error, setError] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const viewing = mode === "viewing";
  const agent = useMemo(
    () => ({ id: "assistant", name: assistant, kind: "agent" }) as const,
    [assistant],
  );
  const refresh = useCallback(() => setThreads([...store.values()]), [store]);
  useEffect(() => {
    store.observe(refresh);
    return () => store.unobserve(refresh);
  }, [store, refresh]);

  const client = useMemo(
    () =>
      commentClient(store, (c) => {
        setLoose(false);
        if (
          mentionedAgents(c.body).includes(agent.id) ||
          c.body.startsWith("@" + agent.name + " ")
        )
          setMentions((pending) => [...pending, c]);
      }),
    [store, agent],
  );

  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const update = () => setVersion((v) => v + 1);
    editor.on("update", update);
    return () => {
      editor.off("update", update);
    };
  }, [editor]);
  useEffect(() => {
    if (editor && !editor.isDestroyed && mode === "suggesting")
      return startSuggesting(editor);
  }, [editor, mode]);
  const suggestions = useMemo(
    () => (editor && !viewing ? collectSuggestions(editor.state.doc) : []),
    [editor, version, viewing],
  );
  const show = useCallback(
    (
      next: typeof panel,
      id: string | null = null,
      anchor: CommentAnchor | null = null,
    ) => {
      setActive(id);
      setPanel(next);
      setDraft(anchor);
      setLoose(false);
      setSearch(null);
      setFilter("all");
      setError("");
    },
    [],
  );
  useEffect(() => {
    if (viewing) show(null);
  }, [viewing, show]);
  useEffect(() => {
    if (!anchor) return;
    if (!viewing) show("comments", null, anchor);
    onClearAnchor();
  }, [anchor, onClearAnchor, show, viewing]);
  useEffect(() => {
    const id = openThreads[0];
    if (!id || id === "draft" || !editor?.isEditable) return;
    show(store.has(id) ? "comments" : "suggestions", id);
  }, [openThreads, editor, store, show]);
  useEffect(() => {
    if (!editor || editor.isDestroyed) return;
    const marks = threads.map((t) => ({
      id: t.id,
      anchor: t.anchor ?? null,
      resolved: !!t.resolved_at,
    }));
    if (draft) marks.push({ id: "draft", anchor: draft, resolved: false });
    setCommentThreads(editor, viewing ? [] : marks, draft ? "draft" : active);
  }, [editor, threads, active, viewing, draft]);

  // Replies from the assistant stay in the original thread for review.
  // Use the current Yjs range, never fall back to the full page for a lost anchor.
  useEffect(() => {
    if (!mention || !editor) return;
    const controller = new AbortController();
    async function reply(editor: Editor, comment: Comment) {
      const id = comment.thread_id;
      const current = () =>
        store
          .get(id)
          ?.comments.some(
            (c) =>
              c.id === comment.id && !c.deleted_at && c.body === comment.body,
          );
      if (!current()) return;
      const range = threadRange(editor, id);
      if (!range && store.get(id)?.anchor?.start)
        throw new Error("评论原文已删除，请重新选择。");
      const instruction = bodyToDraft(comment.body)
        .text.replace("@" + agent.name, "")
        .trim();
      if (!instruction) throw new Error("请在提及助手后说明要做的修改。");
      const context = askRange(editor, range?.from ?? 0, range?.to ?? 0);
      const result = await askDoc(url, context, instruction, controller.signal);
      if (controller.signal.aborted || !current()) return;
      if (range) {
        const moved = threadRange(editor, id);
        if (
          !moved ||
          askRange(editor, moved.from, moved.to).selection !== context.selection
        )
          throw new Error("评论原文已删除或改动，请重新提及助手。");
      }
      appendReply(store, id, result, agent);
    }
    setError("");
    reply(editor, mention)
      .catch((e) => {
        if (controller.signal.aborted) return;
        if (e instanceof ApiError)
          toast.add({
            type: "error",
            title: e.message,
            timeout: 6500,
          });
        else {
          logger.warn({
            event: "chat.doc_edit_failed",
            stage: "review",
            field,
            ...errorFields(e, [mention.body]),
          });
          setError(e instanceof Error ? e.message : "未能生成修改，请重试。");
        }
      })
      .finally(() => {
        if (!controller.signal.aborted)
          setMentions((pending) => pending.slice(1));
      });
    return () => controller.abort();
  }, [editor, mention, agent, url, store]);

  if (viewing) return null;
  const query = search?.trim().toLowerCase();
  const visible = threads.filter((t) => {
    if (
      filter === "agent" &&
      !t.comments.some(
        (c) => c.author.kind === "agent" || mentionedAgents(c.body).length,
      )
    )
      return false;
    if (
      filter === "reply" &&
      t.comments.filter((c) => !c.deleted_at).length < 2
    )
      return false;
    return (
      !query ||
      [
        t.anchor?.quote,
        ...t.comments.map((c) => bodyToDraft(c.body).text),
      ].some((s) => s?.toLowerCase().includes(query))
    );
  });
  const commenting = panel === "comments";
  const title = commenting ? "评论" : "建议";
  function close() {
    show(null);
    trigger.current?.focus();
  }
  function newComment() {
    const selected = editor && selectionToAnchor(editor);
    show("comments", null, selected);
    if (!selected) setLoose(true);
  }
  return (
    <div
      className="doc-review"
      onKeyDown={(event) => {
        if (
          !event.nativeEvent.isComposing &&
          event.key === "Escape" &&
          panel &&
          !event.defaultPrevented
        ) {
          event.stopPropagation();
          // OAA handles Escape in its @ picker and comment draft.
          if (event.target instanceof HTMLTextAreaElement) return;
          if (search !== null) setSearch(null);
          else close();
        }
      }}
    >
      <button
        type="button"
        className="doc-review-toggle"
        aria-label="评论"
        title="评论"
        aria-expanded={!!panel}
        ref={trigger}
        onClick={() => show(panel ? null : "comments")}
      >
        <MessageCircle fill={panel ? "currentColor" : "none"} />
        {suggestions.length > 0 && <span>{suggestions.length}</span>}
      </button>
      <DropdownMenu>
        <DropdownMenuTrigger
          className="doc-review-more"
          aria-label="评论与建议"
          title="评论与建议"
        >
          <ChevronDown />
        </DropdownMenuTrigger>
        <DropdownMenuContent className="w-max min-w-36" align="end">
          <DropdownMenuItem onClick={newComment} disabled={!editor}>
            <MessageCirclePlus />
            添加评论
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => show("comments")}>
            <MessageCircle />
            查看评论
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => show("suggestions")}>
            <TextCursorInput />
            查看建议{suggestions.length > 0 && " (" + suggestions.length + ")"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {panel && (
        <section className="doc-review-panel" role="dialog" aria-label={title}>
          <div className="doc-review-head">
            {search === null ? (
              <strong>{title}</strong>
            ) : (
              <input
                type="search"
                autoFocus
                value={search}
                placeholder="搜索评论"
                aria-label="搜索评论"
                onChange={(event) => setSearch(event.target.value)}
              />
            )}
            {commenting && (
              <>
                <button
                  type="button"
                  aria-label="搜索评论"
                  title="搜索评论"
                  onClick={() => setSearch(search === null ? "" : null)}
                >
                  <Search />
                </button>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    title="筛选评论"
                    aria-label="筛选评论"
                    aria-pressed={filter !== "all"}
                  >
                    <ListFilter />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent className="w-max min-w-36" align="end">
                    <DropdownMenuRadioGroup
                      value={filter}
                      onValueChange={setFilter}
                    >
                      <DropdownMenuRadioItem value="all" closeOnClick>
                        全部评论
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="reply" closeOnClick>
                        有回复的评论
                      </DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="agent" closeOnClick>
                        与{assistant}相关
                      </DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </>
            )}
            <button
              type="button"
              aria-label={"关闭" + title}
              title="关闭"
              onClick={close}
            >
              <X />
            </button>
          </div>
          {commenting ? (
            <>
              {mention && <div role="status">{assistant} 正在回复…</div>}
              {error && <div role="alert">{error}</div>}
              <CommentsPanel
                key={draft?.start ?? (loose ? "compose" : "list")}
                client={client}
                pageId={field}
                me={me}
                editor={editor}
                threads={visible}
                reload={refresh}
                active={active}
                setActive={setActive}
                draft={draft}
                setDraft={setDraft}
                candidates={[agent]}
                nameOf={(kind) => (kind === "agent" ? assistant : owner.name)}
                canWrite
                onClose={close}
                docVersion={version}
                composer={loose}
                emptyText={
                  query || filter !== "all" ? "没有匹配的评论" : "暂无评论"
                }
              />
            </>
          ) : (
            <div className="doc-revisions">
              {editor &&
                suggestions.map((s) => (
                  <Suggestion
                    key={s.id}
                    editor={editor}
                    suggestion={s}
                    active={s.id === active}
                  />
                ))}
              {!suggestions.length && (
                <div className="oad-comments-empty">暂无建议</div>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}
