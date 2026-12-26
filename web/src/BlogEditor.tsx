import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { History } from "lucide-react";
import { createPortal } from "react-dom";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "@/components/ui/toast";
import {
  BLOG_CONTENT_LIMIT,
  BLOG_TITLE_LIMIT,
  type BlogPost,
  type Tag,
} from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import MarkdownEditor from "./DiaryMarkdownEditor";
import BlogOutline from "./BlogOutline";
import MeetingDemo from "./MeetingDemo";
import { meetingDecorations } from "./meetingDecorations";
import TagPicker from "./TagPicker";
import type { TagDraft } from "./TagDialog";
import { changedTagIds } from "./tags";

export default function BlogEditor({
  post,
  tags,
  onSaveTag,
  folderId,
  parentId,
  onDraftTitleChange,
  saving,
  onSavingChange,
  onSaved,
  actionsContainer,
  busy,
  onShowHistory,
  onUnauthorized,
  onDirtyChange,
  onInitialized,
}: {
  post: BlogPost | null;
  tags?: Tag[];
  onSaveTag: (draft: TagDraft) => Promise<Tag>;
  folderId: number | null;
  parentId?: number;
  onDraftTitleChange?: (title: string) => void;
  saving: boolean;
  onSavingChange: (saving: boolean) => void;
  onSaved: (saved: BlogPost) => void;
  actionsContainer: HTMLElement | null;
  busy: boolean;
  onShowHistory: () => void;
  onUnauthorized: () => void;
  onInitialized: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [container, setContainer] = useState<HTMLFormElement | null>(null);
  const focusAfterSave = useRef<HTMLElement | null>(null);
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [demo, setDemo] = useState<HTMLElement | null>(null);
  const decorations = useMemo(() => meetingDecorations(setDemo), []);
  const [title, setTitle] = useState(post?.title ?? "");
  const [tagIds, setTagIds] = useState(post?.tagIds ?? []);
  const changedTags = changedTagIds(post?.tagIds ?? [], tagIds, tags);
  // Keep the live editor mounted when a save updates the server version.
  const [initialMarkdown] = useState(post?.content ?? "");
  const [content, setContent] = useState(initialMarkdown);
  const dirty =
    changedTags !== undefined ||
    title.trim() !== (post?.title ?? "") ||
    content !== (post?.content ?? "");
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

  useEffect(() => {
    if (!container || !actionsContainer) return;
    const saveShortcut = (event: KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "s"
      )
        return;
      // 弹窗打开时，顶栏会先标为 aria-hidden，焦点随后才移入弹窗。
      const activeForm = document.activeElement?.closest("form");
      if (
        (activeForm && activeForm !== container) ||
        actionsContainer.closest('[aria-hidden="true"]')
      )
        return;
      event.preventDefault();
      if (!event.repeat && !event.isComposing) container.requestSubmit();
    };
    document.addEventListener("keydown", saveShortcut, true);
    return () => document.removeEventListener("keydown", saveShortcut, true);
  }, [container, actionsContainer]);

  // 保存期间表单为 inert。若用户没有移到别处，恢复原输入位置。
  useLayoutEffect(() => {
    if (saving) return;
    if (document.activeElement === document.body)
      focusAfterSave.current?.focus({ preventScroll: true });
    focusAfterSave.current = null;
  }, [saving]);

  async function save() {
    if (!canSave) return;
    focusAfterSave.current =
      container?.querySelector<HTMLElement>(":focus") ?? null;
    onSavingChange(true);
    try {
      const saved = await request<BlogPost>(
        post ? "/api/blog/" + post.id : "/api/blog",
        {
          method: post ? "PUT" : "POST",
          body: jsonBody({
            title,
            content,
            tagIds: changedTags,
            version: post?.version,
            folderId: post || parentId ? undefined : folderId,
            parentId,
          }),
        },
      );
      setTitle(saved.title);
      setTagIds(saved.tagIds);
      onSaved(saved);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else toast.add({ type: "error", title: (cause as Error).message });
    } finally {
      onSavingChange(false);
    }
  }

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
          <Textarea
            aria-label="文章标题"
            placeholder="文章标题"
            id="blog-title"
            name="blog-title"
            autoComplete="off"
            rows={1}
            className="min-h-0 resize-none border-0 bg-transparent p-0 text-2xl leading-snug font-semibold shadow-none focus-visible:ring-0 md:text-3xl dark:bg-transparent"
            maxLength={BLOG_TITLE_LIMIT}
            value={title}
            onKeyDown={(event) => {
              if (event.key === "Enter" && !event.nativeEvent.isComposing) {
                event.preventDefault();
                container?.requestSubmit();
              }
            }}
            onChange={(e) => {
              const value = e.target.value.replace(/[\r\n]+/g, " ");
              setTitle(value);
              onDraftTitleChange?.(value);
            }}
          />
        </div>
        <div className="diary-dialog-body">
          <MarkdownEditor
            markdown={initialMarkdown}
            label="文章"
            placeholder="写下你的理解、步骤或例子…"
            readOnly={false}
            dialog={container}
            toolbarContainer={toolbar}
            decorations={decorations}
            hideBlockHandle
            onInitialized={onInitialized}
            onChange={setContent}
          />
          {demo && createPortal(<MeetingDemo />, demo)}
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
              <TagPicker
                scope="blog"
                tags={tags ?? []}
                value={tagIds}
                disabled={!tags || saving || busy}
                onChange={setTagIds}
                onSaveTag={onSaveTag}
              />
              <div ref={setToolbar} inert={saving} />
              <Button
                type="submit"
                form="blog-editor"
                aria-keyshortcuts="Control+S Meta+S"
                size="sm"
                className="blog-save sm:ml-1"
                disabled={!canSave}
              >
                {saving ? "保存中" : tooLong ? "正文超限" : "保存"}
              </Button>
            </>,
            actionsContainer,
          )}
      </form>
      {container && <BlogOutline form={container} markdown={content} />}
    </div>
  );
}
