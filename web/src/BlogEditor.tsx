import { lazy, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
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
}: {
  post: BlogPost | null;
  onSaved: (saved: BlogPost) => void;
  onClose: () => void;
  onUnauthorized: () => void;
}) {
  const dialog = useRef<HTMLDivElement>(null);
  const [title, setTitle] = useState(post?.title ?? "");
  const [content, setContent] = useState(post?.content ?? "");
  const [saving, setSaving] = useState(false);
  const [discard, setDiscard] = useState(false);
  const [error, setError] = useState("");
  const dirty =
    title !== (post?.title ?? "") || content !== (post?.content ?? "");
  const tooLong = content.length > BLOG_CONTENT_LIMIT;
  const canSave =
    dirty && title.trim() && content.trim() && !tooLong && !saving;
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
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
      setSaving(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        ref={dialog}
        className="diary-dialog"
        showCloseButton={false}
      >
        <form
          className="diary-dialog-form"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <header className="diary-dialog-header">
            <DialogTitle className="pl-2 text-base">
              {post ? "编辑文章" : "写文章"}
            </DialogTitle>
          </header>
          <div className="diary-dialog-schedule">
            <Input
              autoFocus
              aria-label="文章标题"
              placeholder="文章标题"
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
                dialog={dialog.current}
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
        </form>
        {discard && (
          <ConfirmDialog
            title="放弃未保存的修改？"
            action="放弃修改"
            busy={false}
            onCancel={() => setDiscard(false)}
            onConfirm={onClose}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
