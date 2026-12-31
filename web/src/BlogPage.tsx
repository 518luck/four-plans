import {
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import {
  CornerDownRight,
  FileText,
  Library,
  Search,
  SquarePen,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { toast } from "@/components/ui/toast";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupInput,
} from "@/components/ui/input-group";
import type {
  BlogFolder,
  BlogPost,
  BlogSummary,
  Tag,
} from "../../shared/contracts";
import type { TagDraft } from "./TagDialog";
import { ApiError, jsonBody, request } from "./api";
import { useWorkspaceResource } from "./workspaceRefresh";
import BlogHistory from "./BlogHistory";
import ConfirmDialog from "./ConfirmDialog";
import { DeferredSection } from "./LazySection";
import PageLoading from "./PageLoading";
import BlogLibrary from "./BlogLibrary";
import { blogTree, type BlogDraft, type BlogView } from "./blogTree";
import "./mascot-diary.css";
import "./blog.css";

const loadBlogEditor = () => import("./BlogEditor");
const BlogEditor = lazy(loadBlogEditor);

type DeleteTarget = Pick<BlogPost, "id" | "title" | "version">;

export default function BlogPage({
  active,
  dirty,
  onDirtyChange,
  onSaveTag,
  actionsContainer,
  navigationContainer,
  onUnauthorized,
}: {
  active: boolean;
  dirty: boolean;
  onDirtyChange: (dirty: boolean) => void;
  onSaveTag: (draft: TagDraft) => Promise<Tag>;
  actionsContainer: HTMLElement | null;
  navigationContainer: HTMLElement | null;
  onUnauthorized: () => void;
}) {
  const top = useRef<HTMLElement>(null);
  const { data: tags, saved: saveTags } = useWorkspaceResource<Tag[]>(
    active,
    "/api/blog/tags",
    onUnauthorized,
  );
  const [query, setQuery] = useState("");
  const term = query.trim();
  const searching = Boolean(term);
  const [folders, setFolders] = useState<BlogFolder[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [posts, setPosts] = useState<BlogSummary[] | null>(null);
  const tree = useMemo(() => blogTree(folders, posts ?? []), [folders, posts]);
  const [matches, setMatches] = useState<BlogSummary[] | null>(null);
  const [post, setPost] = useState<BlogPost | null>(null);
  const [refresh, setRefresh] = useState(0);
  const [directoryError, setDirectoryError] = useState("");
  const [searchError, setSearchError] = useState("");
  const listError = directoryError || searchError;
  const [creating, setCreating] = useState<BlogDraft | null>(null);
  const [draftTitle, setDraftTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [savingTag, setSavingTag] = useState(false);
  const [pendingLeave, setPendingLeave] = useState<BlogView | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [deleting, setDeleting] = useState<{
    root: DeleteTarget;
    descendants: (DeleteTarget & { depth: number })[];
    closesEditor: boolean;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [editorKey, setEditorKey] = useState(0);
  const [editorReady, setEditorReady] = useState(false);
  const onInitialized = useCallback(() => setEditorReady(true), []);
  const opening = busy && !deleting;
  const editing = creating !== null || post !== null;
  const loading = opening || (editing && !editorReady);
  const editorLoading = <PageLoading>正在打开文章…</PageLoading>;

  // Dialogs render outside the page. Close them when browser history hides the draft.
  useLayoutEffect(() => {
    if (active) return;
    setHistoryOpen(false);
    setPendingLeave(null);
    setDeleting(null);
  }, [active]);

  useLayoutEffect(() => {
    if (creating && editorReady)
      top.current
        ?.querySelector<HTMLTextAreaElement>("#blog-title")
        ?.focus({ preventScroll: true });
  }, [creating, editorReady]);

  // A search narrows the list only. Moving and deleting must use the entire tree.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setDirectoryError("");
    Promise.all([
      request<BlogSummary[]>("/api/blog", { signal }),
      request<BlogFolder[]>("/api/blog/folders", { signal }),
    ])
      .then(([result, directory]) => {
        if (signal.aborted) return;
        setPosts(result);
        setFolders(directory);
        setSelected((id) => (directory.some((f) => f.id === id) ? id : null));
      })
      .catch((cause) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setDirectoryError((cause as Error).message);
      });
    return () => controller.abort();
  }, [refresh, searching, onUnauthorized]);

  useEffect(() => {
    setSearchError("");
    if (!term) {
      setMatches(null);
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const result = await request<BlogSummary[]>(
          "/api/blog?q=" + encodeURIComponent(term),
          { signal },
        );
        if (!signal.aborted) setMatches(result);
      } catch (cause) {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setSearchError((cause as Error).message);
      }
    }, 180);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [term, refresh, onUnauthorized]);

  function show(article: BlogPost | null) {
    setCreating(null);
    setDraftTitle("");
    setEditorReady(false);
    setEditorKey((key) => key + 1);
    setHistoryOpen(false);
    setPost(article);
    onDirtyChange(false);
    top.current?.scrollIntoView({ block: "start" });
  }

  function afterSave(saved: BlogPost, restore = false) {
    setQuery("");
    if (restore) show(saved);
    else {
      setCreating(null);
      setPost(saved);
    }
    setRefresh((x) => x + 1);
  }

  async function saveTag(draft: TagDraft) {
    setSavingTag(true);
    try {
      const saved = await onSaveTag(draft);
      saveTags((items = []) => [
        ...items.filter((tag) => tag.id !== saved.id),
        saved,
      ]);
      return saved;
    } finally {
      setSavingTag(false);
    }
  }

  function navigate(view: BlogView) {
    if (dirty) setPendingLeave(view);
    else openView(view);
  }

  function openView(view: BlogView) {
    setPendingLeave(null);
    if (view.type === "post") return void openPost(view.id);
    if (!editing && view.type === "list" && view.folderId === selected)
      setQuery("");
    setSelected(view.folderId);
    show(null);
    if (view.type === "write") setCreating(view);
  }

  async function openPost(id: number) {
    void loadBlogEditor().catch(() => {});
    setBusy(true);
    top.current?.scrollIntoView({ block: "start" });
    try {
      show(await request<BlogPost>("/api/blog/" + id));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else toast.add({ type: "error", title: (cause as Error).message });
    } finally {
      setBusy(false);
    }
  }

  function confirmDelete(item: DeleteTarget) {
    const versionShown = (entry: DeleteTarget) =>
      entry.id === post?.id ? post : entry;
    const root = versionShown(item);
    const descendants = tree.descendants(item.id).map(({ post, depth }) => ({
      ...versionShown(post),
      depth,
    }));
    const current = post?.id ?? creating?.parentId;
    setDeleting({
      root,
      descendants,
      closesEditor:
        root.id === current || descendants.some((p) => p.id === current),
    });
  }

  async function remove() {
    if (!deleting) return;
    const { root, descendants, closesEditor } = deleting;
    setBusy(true);
    try {
      await request<void>("/api/blog/" + root.id, {
        method: "DELETE",
        body: jsonBody({
          version: root.version,
          descendants: descendants.map(({ id, version }) => [id, version]),
        }),
      });
      if (closesEditor) show(null);
      setRefresh((x) => x + 1);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else {
        if (cause instanceof ApiError && cause.status === 409)
          setRefresh((x) => x + 1);
        toast.add({ type: "error", title: (cause as Error).message });
      }
    } finally {
      setBusy(false);
      setDeleting(null);
    }
  }

  return (
    <section
      ref={top}
      hidden={!active}
      className="scroll-mt-[var(--workspace-header-height)]"
    >
      {active && (
        <BlogLibrary
          tree={tree}
          tags={tags}
          posts={searching && matches ? matches : (posts ?? [])}
          selected={selected}
          current={post?.id}
          draftParentId={creating?.parentId}
          draftTitle={draftTitle}
          navigation={navigationContainer}
          busy={busy || saving || savingTag}
          searching={searching}
          showList={!editing && !opening && !listError && posts !== null}
          onNavigate={navigate}
          onDelete={confirmDelete}
          onRefresh={() => setRefresh((x) => x + 1)}
          onUnauthorized={onUnauthorized}
        />
      )}
      {editing &&
        !loading &&
        actionsContainer &&
        createPortal(
          <Button
            variant="ghost"
            size="sm"
            className="px-1 max-[400px]:size-8 min-[901px]:hidden"
            aria-label="博客"
            disabled={busy || saving}
            onClick={() => navigate({ type: "list", folderId: selected })}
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
                  size="sm"
                  onClick={() =>
                    navigate({ type: "write", folderId: selected })
                  }
                >
                  <SquarePen data-icon="inline-start" />
                  写文章
                </Button>
              </>,
              actionsContainer,
            )}
          <h1 className="sr-only">我的博客</h1>
        </>
      )}
      {editing || opening ? (
        <DeferredSection key={editorKey} fallback={editorLoading}>
          {loading && editorLoading}
          {editing && (
            <div hidden={loading}>
              <BlogEditor
                folderId={selected}
                tags={tags}
                onSaveTag={saveTag}
                parentId={creating?.parentId}
                onDraftTitleChange={
                  creating?.parentId ? setDraftTitle : undefined
                }
                post={post}
                saving={saving}
                onSavingChange={setSaving}
                onInitialized={onInitialized}
                actionsContainer={loading ? null : actionsContainer}
                busy={busy || savingTag}
                onShowHistory={() => setHistoryOpen(true)}
                onUnauthorized={onUnauthorized}
                onDirtyChange={onDirtyChange}
                onSaved={afterSave}
              />
            </div>
          )}
        </DeferredSection>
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
      {deleting && (
        <ConfirmDialog
          title={
            deleting.descendants.length
              ? "删除文章及全部子文章？"
              : "删除文章？"
          }
          description={
            <span className="block max-h-[calc(100dvh-15rem)] overflow-y-auto">
              {deleting.descendants.length
                ? `以下 ${deleting.descendants.length + 1} 篇文章和全部历史版本将永久删除，无法恢复。`
                : "文章和全部历史版本将一起删除，无法恢复。"}
              {dirty && deleting.closesEditor && "当前未保存的修改也会丢失。"}
              <span className="blog-delete-list mt-3 block max-h-[30dvh] overflow-y-auto rounded-md bg-muted p-3 text-left">
                <span className="flex items-start gap-2 font-medium text-foreground">
                  <FileText size={15} className="mt-0.5 shrink-0" />
                  <span className="wrap-anywhere">{deleting.root.title}</span>
                </span>
                {deleting.descendants.map((child) => (
                  <span
                    key={child.id}
                    className="mt-1 flex items-start gap-2"
                    style={{ paddingLeft: `min(${child.depth * 16}px, 30%)` }}
                  >
                    <CornerDownRight size={14} className="mt-0.5 shrink-0" />
                    <span className="wrap-anywhere">{child.title}</span>
                  </span>
                ))}
              </span>
            </span>
          }
          action={
            deleting.descendants.length
              ? `删除 ${deleting.descendants.length + 1} 篇文章`
              : "删除"
          }
          busy={busy}
          onCancel={() => setDeleting(null)}
          onConfirm={remove}
        />
      )}
      {pendingLeave && (
        <ConfirmDialog
          title="放弃未保存的修改？"
          action="放弃修改"
          busy={false}
          onCancel={() => setPendingLeave(null)}
          onConfirm={() => openView(pendingLeave)}
        />
      )}
    </section>
  );
}
