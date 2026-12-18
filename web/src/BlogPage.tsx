import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Library, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import type { BlogFolder, BlogPost, BlogSummary } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import BlogHistory from "./BlogHistory";
import BlogEditor from "./BlogEditor";
import ConfirmDialog from "./ConfirmDialog";
import LazySection from "./LazySection";
import PageLoading from "./PageLoading";
import BlogLibrary from "./BlogLibrary";
import "./mascot-diary.css";
import "./blog.css";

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
  const [outlineContainer, setOutlineContainer] =
    useState<HTMLDivElement | null>(null);
  const [query, setQuery] = useState("");
  const [folders, setFolders] = useState<BlogFolder[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [posts, setPosts] = useState<BlogSummary[] | null>(null);
  const [post, setPost] = useState<BlogPost | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [listError, setListError] = useState("");
  const [error, setError] = useState("");
  const [creating, setCreating] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<
    | { type: "list"; folderId: number | null; write: boolean }
    | { type: "post"; id: number }
    | null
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
          const [result, directory] = await Promise.all([
            request<BlogSummary[]>("/api/blog?q=" + encodeURIComponent(query), {
              signal,
            }),
            request<BlogFolder[]>("/api/blog/folders", { signal }),
          ]);
          if (!signal.aborted) {
            setPosts(result);
            setFolders(directory);
            setSelected((id) =>
              directory.some((f) => f.id === id) ? id : null,
            );
          }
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

  function requestLeaveToList(folderId: number | null, write = false) {
    if (!editing && folderId === selected) setQuery("");
    if (dirty) setPendingLeave({ type: "list", folderId, write });
    else {
      setSelected(folderId);
      show(null);
      setCreating(write);
    }
  }

  function requestOpen(id: number) {
    if (dirty) setPendingLeave({ type: "post", id });
    else void openPost(id);
  }

  function confirmLeave() {
    if (!pendingLeave) return;
    if (pendingLeave.type === "post") void openPost(pendingLeave.id);
    else {
      setSelected(pendingLeave.folderId);
      show(null);
      setCreating(pendingLeave.write);
    }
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
    <section ref={top} className="scroll-mt-[var(--workspace-header-height)]">
      <BlogLibrary
        folders={folders}
        posts={posts ?? []}
        selected={selected}
        current={post?.id}
        creating={creating}
        navigation={navigationContainer}
        busy={busy}
        searching={Boolean(query.trim())}
        showList={!editing && !opening && !listError && posts !== null}
        onOpen={requestOpen}
        onSelect={requestLeaveToList}
        onRefresh={() => setRefresh((x) => x + 1)}
        onUnauthorized={onUnauthorized}
        outline={setOutlineContainer}
      />
      {editing &&
        !loading &&
        actionsContainer &&
        createPortal(
          <Button
            variant="ghost"
            size="sm"
            className="px-1 max-[400px]:size-8 min-[901px]:hidden"
            aria-label="博客"
            disabled={busy}
            onClick={() => requestLeaveToList(selected)}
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
          <h1 className="sr-only">我的博客</h1>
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
                folderId={selected}
                post={post}
                onInitialized={onInitialized}
                outlineContainer={loading ? null : outlineContainer}
                actionsContainer={loading ? null : actionsContainer}
                busy={busy}
                onShowHistory={() => setHistoryOpen(true)}
                onDelete={() => setDeleting(true)}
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
      ) : null}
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
