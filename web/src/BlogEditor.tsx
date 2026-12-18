import { lazy, Suspense, useEffect, useState } from "react";
import { History, Trash2 } from "lucide-react";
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
import ConfirmDialog from "./ConfirmDialog";

const BlogOutline = lazy(() => import("./BlogOutline"));
const MarkdownEditor = lazy(() => import("./DiaryMarkdownEditor"));

export default function BlogEditor({
  post,
  folderId,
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
  // 刷新目录时选中的文件夹可能消失，不能悄悄改变这篇草稿的保存位置。
  const [draftFolderId] = useState(folderId);
  const [confirmRoot, setConfirmRoot] = useState(false);
  // Keep the live editor mounted when a save updates the server version.
  const [initialMarkdown] = useState(post?.content ?? "");
  const [content, setContent] = useState(initialMarkdown);
  const [saving, setSaving] = useState(false);
  const dirty =
    title.trim() !== (post?.title ?? "") || content !== (post?.content ?? "");
  const tooLong = content.length > BLOG_CONTENT_LIMIT;
  const canSave =
    dirty && title.trim() && content.trim() && !tooLong && !saving;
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
  async function save(destination = draftFolderId) {
    if (!canSave) return;
    setSaving(true);
    try {
      const saved = await request<BlogPost>(
        post ? "/api/blog/" + post.id : "/api/blog",
        {
          method: post ? "PUT" : "POST",
          body: jsonBody({
            title,
            content,
            version: post?.version,
            folderId: post ? undefined : destination,
          }),
        },
      );
      setTitle(saved.title);
      onSaved(saved);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else if (
        !post &&
        destination !== null &&
        cause instanceof ApiError &&
        cause.code === "folder_not_found"
      )
        setConfirmRoot(true);
      else toast.add({ type: "error", title: (cause as Error).message });
    } finally {
      setSaving(false);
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
                  disabled={busy}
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
                  disabled={busy}
                  onClick={onDelete}
                >
                  <Trash2 />
                </Button>
              )}
            </>,
            actionsContainer,
          )}
      </form>
      {confirmRoot && (
        <ConfirmDialog
          title="原文件夹已删除，保存到顶层？"
          description="取消后可以继续编辑，草稿还没有保存。"
          action="保存到顶层"
          busy={saving}
          onCancel={() => setConfirmRoot(false)}
          onConfirm={() => {
            setConfirmRoot(false);
            void save(null);
          }}
        />
      )}
      {container && (
        <Suspense fallback={null}>
          <BlogOutline form={container} markdown={content} />
        </Suspense>
      )}
    </div>
  );
}
