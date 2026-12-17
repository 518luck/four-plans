import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ChevronRight,
  FileText,
  History,
  Library,
  Plus,
  Search,
  Trash2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import type { BlogPost, BlogSummary } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import BlogHistory from "./BlogHistory";
import BlogEditor from "./BlogEditor";
import ConfirmDialog from "./ConfirmDialog";
import LazySection from "./LazySection";
import PageLoading from "./PageLoading";
import { taskMarkdownText } from "./taskMarkdown";
import "./mascot-diary.css";
import "./blog.css";

const date = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "long",
  timeZone: "Asia/Shanghai",
});

export default function BlogPage({
  actionsContainer,
  navigationContainer,
  onUnauthorized,
}: {
  actionsContainer: HTMLElement | null;
  navigationContainer: HTMLElement | null;
  onUnauthorized: () => void;
}) {
  const top = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const [posts, setPosts] = useState<BlogSummary[] | null>(null);
  const [post, setPost] = useState<BlogPost | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<
    { type: "list" } | { type: "post"; id: number } | null
  >(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [editorReady, setEditorReady] = useState(false);
  const onInitialized = useCallback(() => setEditorReady(true), []);
  const opening = busy && !deleting;
  const editing = creating || post !== null;
  const loading = opening || (editing && !editorReady);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setListError("");
    const timer = setTimeout(
      async () => {
        try {
          const result = await request<BlogSummary[]>(
            "/api/blog?q=" + encodeURIComponent(query),
            { signal },
          );
          if (!signal.aborted) setPosts(result);
        } catch (cause) {
          if (signal.aborted) return;
          if (cause instanceof ApiError && cause.status === 401)
            onUnauthorized();
          else setListError((cause as Error).message);
        }
      },
      query ? 180 : 0,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, refresh, onUnauthorized]);

  function show(article: BlogPost | null) {
    setCreating(false);
    setEditorReady(false);
    setEditorKey((key) => key + 1);
    setHistoryOpen(false);
    setPost(article);
    setDirty(false);
    setError("");
    top.current?.scrollIntoView({ block: "start" });
  }

  function afterSave(saved: BlogPost, restore = false) {
    setQuery("");
    if (restore) show(saved);
    else {
      setCreating(false);
      setPost(saved);
      setError("");
    }
    setRefresh((x) => x + 1);
  }

  function requestLeaveToList() {
    if (!editing) setQuery("");
    if (dirty) setPendingLeave({ type: "list" });
    else show(null);
  }

  function requestOpen(id: number) {
    if (dirty) setPendingLeave({ type: "post", id });
    else void openPost(id);
  }

  function confirmLeave() {
    if (!pendingLeave) return;
    if (pendingLeave.type === "post") void openPost(pendingLeave.id);
    else show(null);
    setPendingLeave(null);
  }

  async function openPost(id: number) {
    setBusy(true);
    setError("");
    top.current?.scrollIntoView({ block: "start" });
    try {
      show(await request<BlogPost>("/api/blog/" + id));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function remove() {
    if (!post) return;
    setBusy(true);
    try {
      await request<void>("/api/blog/" + post.id, {
        method: "DELETE",
        body: jsonBody({ version: post.version }),
      });
      show(null);
      setRefresh((x) => x + 1);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setBusy(false);
      setDeleting(false);
    }
  }

  return (
    <section
      ref={top}
      className="scroll-mt-[var(--workspace-header-height)] pt-[var(--workspace-section-top)] pb-10"
    >
      {navigationContainer &&
        createPortal(
          <>
            <Button
              variant="ghost"
              className={post ? "nav-item" : "nav-item active"}
              aria-current={!post ? "page" : undefined}
              disabled={busy}
              onClick={requestLeaveToList}
            >
              {!post && <span className="nav-active-pill" />}
              <Library />
              全部文章
            </Button>
            {posts?.map((item) => {
              const active = post?.id === item.id;
              return (
                <Button
                  key={item.id}
                  variant="ghost"
                  className={active ? "nav-item active" : "nav-item"}
                  disabled={busy}
                  aria-current={active ? "page" : undefined}
                  onClick={() => requestOpen(item.id)}
                >
                  {active && <span className="nav-active-pill" />}
                  <FileText />
                  <span className="truncate" title={item.title}>
                    {item.title}
                  </span>
                </Button>
              );
            })}
          </>,
          navigationContainer,
        )}
      {editing &&
        !loading &&
        actionsContainer &&
        createPortal(
          <Button
            variant="ghost"
            size="sm"
            className="mr-auto px-1 max-[400px]:size-8 min-[901px]:hidden"
            aria-label="博客"
            disabled={busy}
            onClick={requestLeaveToList}
          >
            <Library />
            <span className="max-[400px]:hidden">博客</span>
          </Button>,
          actionsContainer,
        )}
      {!editing && !opening && (
        <>
          {actionsContainer &&
            createPortal(
              <>
                <InputGroup className="blog-search mx-auto h-8 sm:max-w-[clamp(15rem,30vw,26rem)]">
                  <InputGroupInput
                    type="search"
                    placeholder="搜索标题或正文…"
                    aria-label="搜索文章"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                  />
                  <InputGroupAddon>
                    <Search />
                  </InputGroupAddon>
                </InputGroup>
                <Button
                  size="icon-sm"
                  aria-label="写文章"
                  onClick={() => {
                    top.current?.scrollIntoView({ block: "start" });
                    setCreating(true);
                  }}
                >
                  <Plus />
                </Button>
              </>,
              actionsContainer,
            )}
          <h1 className="border-b border-border pb-3 text-2xl font-semibold">
            我的博客
          </h1>
        </>
      )}
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {editing || opening ? (
        <LazySection fallback={null}>
          {loading && <PageLoading>正在打开文章…</PageLoading>}
          {editing && (
            <div hidden={loading}>
              <BlogEditor
                key={editorKey}
                post={post}
                onInitialized={onInitialized}
                actionsContainer={loading ? null : actionsContainer}
                postActions={
                  post && (
                    <>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="历史记录"
                        className="max-sm:size-8"
                        disabled={busy}
                        onClick={() => setHistoryOpen(true)}
                      >
                        <History />
                        <span className="hidden sm:inline">历史记录</span>
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        aria-label="删除文章"
                        disabled={busy}
                        onClick={() => setDeleting(true)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )
                }
                onUnauthorized={onUnauthorized}
                onDirtyChange={setDirty}
                onSaved={afterSave}
              />
            </div>
          )}
        </LazySection>
      ) : listError ? (
        <p role="alert" className="py-8 text-center">
          {listError}{" "}
          <Button variant="outline" onClick={() => setRefresh((x) => x + 1)}>
            重试
          </Button>
        </p>
      ) : !posts ? (
        <PageLoading>正在加载文章…</PageLoading>
      ) : posts.length ? (
        <ul className="divide-y divide-border">
          {posts.map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className="group flex w-full cursor-pointer items-center gap-4 rounded-md py-6 text-left focus-visible:ring-2 focus-visible:ring-ring md:gap-8"
                aria-label={item.title}
                disabled={busy}
                onClick={() => requestOpen(item.id)}
              >
                <span className="flex min-w-0 flex-1 flex-col gap-2 md:flex-row md:gap-8">
                  <time
                    className="shrink-0 text-sm text-muted-foreground md:w-28 md:pt-1"
                    dateTime={item.updatedAt}
                  >
                    {date.format(new Date(item.updatedAt))}
                  </time>
                  <span className="min-w-0 wrap-anywhere">
                    <span className="block text-lg font-semibold group-hover:text-primary">
                      {item.title}
                    </span>
                    <span className="mt-2 line-clamp-2 max-w-4xl text-sm leading-6 text-muted-foreground">
                      {taskMarkdownText(
                        item.excerpt.trim().split(/\n\s*\n/)[0],
                      )}
                    </span>
                  </span>
                </span>
                <ChevronRight className="size-4 shrink-0 text-muted-foreground group-hover:text-primary" />
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="py-14 text-center text-muted-foreground">
          {query
            ? "没有找到匹配的文章"
            : "还没有文章，点顶栏的「＋」记录第一篇。"}
        </p>
      )}
      {historyOpen && post && (
        <BlogHistory
          post={post}
          dirty={dirty}
          onClose={() => setHistoryOpen(false)}
          onUnauthorized={onUnauthorized}
          onRestored={(saved) => afterSave(saved, true)}
        />
      )}
      {deleting && post && (
        <ConfirmDialog
          title={"删除「" + post.title + "」？"}
          description="文章和全部历史版本将一起删除，无法恢复。"
          action="删除"
          busy={busy}
          onCancel={() => setDeleting(false)}
          onConfirm={remove}
        />
      )}
      {pendingLeave && (
        <ConfirmDialog
          title="放弃未保存的修改？"
          action="放弃修改"
          busy={false}
          onCancel={() => setPendingLeave(null)}
          onConfirm={confirmLeave}
        />
      )}
    </section>
  );
}
