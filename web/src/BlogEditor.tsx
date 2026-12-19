import { lazy, Suspense, useEffect, useState } from "react";
import { CornerDownRight, History, Trash2 } from "lucide-react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import {
  BLOG_CONTENT_LIMIT,
  BLOG_TITLE_LIMIT,
  type BlogPost,
} from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";

const BlogOutline = lazy(() => import("./BlogOutline"));
const MarkdownEditor = lazy(() => import("./DiaryMarkdownEditor"));

export default function BlogEditor({
  post,
  folderId,
  parent,
  saving,
  onSavingChange,
  onSaved,
  actionsContainer,
  busy,
  onShowHistory,
  onDelete,
  onUnauthorized,
  onDirtyChange,
  onInitialized,
}: {
  post: BlogPost | null;
  folderId: number | null;
  parent?: Pick<BlogPost, "id" | "title">;
  saving: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: (saved: BlogPost) => void;
  actionsContainer: HTMLElement | null;
  busy: boolean;
  onShowHistory: () => void;
  onDelete: () => void;
  onUnauthorized: () => void;
  onInitialized: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [container, setContainer] = useState<HTMLFormElement | null>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [title, setTitle] = useState(post?.title ?? "");
  // Keep the live editor mounted when a save updates the server version.
  const [initialMarkdown] = useState(post?.content ?? "");
  const [content, setContent] = useState(initialMarkdown);
  const dirty =
    title.trim() !== (post?.title ?? "") || content !== (post?.content ?? "");
  const tooLong = content.length > BLOG_CONTENT_LIMIT;
  const canSave =
    dirty && title.trim() && content.trim() && !tooLong && !saving && !busy;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  useEffect(() => {
    if (tooLong)
      toast.add({
        type: "error",
        title: "正文最多 " + BLOG_CONTENT_LIMIT + " 字",
      });
  }, [tooLong]);
  async function save() {
    if (!canSave) return;
    onSavingChange(true);
    try {
      const saved = await request<BlogPost>(
        post ? "/api/blog/" + post.id : "/api/blog",
        {
          method: post ? "PUT" : "POST",
          body: jsonBody({
            title,
            content,
            version: post?.version,
            folderId: post || parent ? undefined : folderId,
            parentId: parent?.id,
          }),
        },
      );
      setTitle(saved.title);
      onSaved(saved);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else toast.add({ type: "error", title: (cause as Error).message });
    } finally {
      onSavingChange(false);
    }
  }
  // Making the form inert avoids refocusing the editor after each save.
  return (
    <div className="blog-writing">
      <form
        id="blog-editor"
        inert={saving}
        ref={setContainer}
        className="diary-dialog-form blog-editor-form"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className="min-w-0">
          {parent && (
            <p className="mb-2 flex items-center gap-1.5 text-sm text-muted-foreground">
              <CornerDownRight size={14} className="shrink-0" />
              <span className="truncate" title={parent.title}>
                {parent.title}
              </span>
              <span className="shrink-0">/ 子文章</span>
            </p>
          )}
          <Input
            aria-label="文章标题"
            placeholder="文章标题"
            id="blog-title"
            name="blog-title"
            autoComplete="off"
            className="h-auto border-0 bg-transparent px-0 text-2xl font-semibold shadow-none focus-visible:ring-0 md:text-3xl dark:bg-transparent"
            maxLength={BLOG_TITLE_LIMIT}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="diary-dialog-body">
          <Suspense fallback={null}>
            <MarkdownEditor
              markdown={initialMarkdown}
              label="文章"
              placeholder="写下你的理解、步骤或例子…"
              readOnly={false}
              dialog={container}
              toolbarContainer={toolbar}
              hideBlockHandle
              onInitialized={onInitialized}
              onChange={setContent}
            />
          </Suspense>
        </div>
        {actionsContainer &&
          createPortal(
            <>
              {post && (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="历史记录"
                  className="max-sm:size-8 min-[901px]:ml-6"
                  disabled={busy || saving}
                  onClick={onShowHistory}
                >
                  <History />
                  <span className="hidden sm:inline">历史记录</span>
                </Button>
              )}
              <div ref={setToolbar} inert={saving} className="ml-auto" />
              <Button
                type="submit"
                form="blog-editor"
                size="sm"
                className="blog-save sm:ml-1"
                disabled={!canSave}
              >
                {saving ? "保存中" : tooLong ? "正文超限" : "保存"}
              </Button>
              {post && (
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label="删除文章"
                  className="ml-1 text-muted-foreground sm:ml-3 hover:text-destructive"
                  disabled={busy || saving}
                  onClick={onDelete}
                >
                  <Trash2 />
                </Button>
              )}
            </>,
            actionsContainer,
          )}
      </form>
      {container && (
        <Suspense fallback={null}>
          <BlogOutline form={container} markdown={content} />
        </Suspense>
      )}
    </div>
  );
}
