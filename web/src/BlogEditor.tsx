import { lazy, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  BLOG_CONTENT_LIMIT,
  BLOG_TITLE_LIMIT,
  type BlogPost,
} from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import ConfirmDialog from "./ConfirmDialog";
import LazySection, { LoadFailure } from "./LazySection";

const MarkdownEditor = lazy(() => import("./DiaryMarkdownEditor"));

export default function BlogEditor({
  post,
  onSaved,
  onClose,
  onUnauthorized,
  onDirtyChange,
}: {
  post: BlogPost | null;
  onSaved: (saved: BlogPost) => void;
  onClose: () => void;
  onUnauthorized: () => void;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const [container, setContainer] = useState<HTMLFormElement | null>(null);
  const [title, setTitle] = useState(post?.title ?? "");
  const [content, setContent] = useState(post?.content ?? "");
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const dirty =
    title.trim() !== (post?.title ?? "") || content !== (post?.content ?? "");
  const tooLong = content.length > BLOG_CONTENT_LIMIT;
  const canSave =
    dirty && title.trim() && content.trim() && !tooLong && !saving;
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  function close() {
    if (saving) return;
    if (dirty) setDiscard(true);
    else onClose();
  }
  async function save() {
    if (!canSave) return;
    setError("");
    setSaving(true);
    try {
      onSaved(
        await request<BlogPost>(post ? "/api/blog/" + post.id : "/api/blog", {
          method: post ? "PUT" : "POST",
          body: jsonBody({ title, content, version: post?.version }),
        }),
      );
      setSaving(false);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
      setSaving(false);
    }
  }
  return (
    <form
      ref={setContainer}
      className="diary-dialog-form blog-editor-form mx-auto mt-8 max-w-3xl"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div className="diary-dialog-schedule">
        <Input
          autoFocus
          aria-label="文章标题"
          placeholder="文章标题"
          className="h-auto border-0 bg-transparent px-0 text-2xl font-semibold shadow-none focus-visible:ring-0 sm:text-3xl dark:bg-transparent"
          maxLength={BLOG_TITLE_LIMIT}
          readOnly={saving}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
      </div>
      <div className="diary-dialog-body">
        <LazySection
          fallback={<p className="mascot-diary-status">正在打开编辑器…</p>}
          failure={<LoadFailure compact />}
        >
          <MarkdownEditor
            markdown={post?.content ?? ""}
            label="文章"
            placeholder="写下你的理解、步骤或例子…"
            readOnly={saving}
            dialog={container}
            onChange={setContent}
          />
        </LazySection>
      </div>
      <footer className="diary-dialog-footer flex flex-wrap items-center justify-end gap-2 border-t border-border">
        {(tooLong || error) && (
          <p role="alert" className="mr-auto text-sm text-destructive">
            {tooLong ? "正文最多 " + BLOG_CONTENT_LIMIT + " 字" : error}
          </p>
        )}
        <Button
          type="button"
          variant="outline"
          disabled={saving}
          onClick={close}
        >
          取消
        </Button>
        <Button type="submit" disabled={!canSave}>
          {saving ? "保存中…" : "保存文章"}
        </Button>
      </footer>
      {discard && (
        <ConfirmDialog
          title="放弃未保存的修改？"
          action="放弃修改"
          busy={false}
          onCancel={() => setDiscard(false)}
          onConfirm={onClose}
        />
      )}
    </form>
  );
}
