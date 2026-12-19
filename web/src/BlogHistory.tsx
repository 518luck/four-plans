import { useEffect, useState } from "react";
import { History, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { edits } from "../../shared/blogDiff";
import type {
  BlogPost,
  BlogPostVersion,
  BlogRevision,
} from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import ConfirmDialog from "./ConfirmDialog";
import PageLoading from "./PageLoading";

const date = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "short",
  timeStyle: "medium",
  timeZone: "Asia/Shanghai",
});

function revealChange(article: HTMLElement | null) {
  article?.querySelector("del, ins")?.scrollIntoView({ block: "nearest" });
}

function Diff({ before, after }: { before: string; after: string }) {
  let cursor = 0;
  const parts = [];
  for (const [offset, removed, inserted] of edits(before, after)) {
    parts.push(before.slice(cursor, offset));
    cursor = offset + removed;
    if (removed)
      parts.push(<del key={"d" + offset}>{before.slice(offset, cursor)}</del>);
    if (inserted) parts.push(<ins key={"i" + offset}>{inserted}</ins>);
  }
  return (
    <>
      {parts}
      {before.slice(cursor)}
    </>
  );
}

export default function BlogHistory({
  post,
  dirty,
  onClose,
  onRestored,
  onUnauthorized,
}: {
  post: BlogPost;
  dirty: boolean;
  onClose: () => void;
  onRestored: (saved: BlogPost) => void;
  onUnauthorized: () => void;
}) {
  const path = "/api/blog/" + post.id;
  const [versions, setVersions] = useState<BlogRevision[]>([]);
  const [selected, setSelected] = useState<number>();
  const [previous, setPrevious] = useState<BlogPostVersion>();
  const [compare, setCompare] = useState(true);
  const [confirming, setConfirming] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const url = path + "/revisions";
        if (selected === undefined) {
          const list = await request<BlogRevision[]>(url, { signal });
          if (signal.aborted) return;
          if (list[0]?.version !== post.version)
            throw new Error("文章已在其他窗口修改，请重新打开文章。");
          setVersions(list);
          setSelected(list[1]?.version);
        } else {
          const article = await request<BlogPostVersion>(url + "/" + selected, {
            signal,
          });
          if (!signal.aborted) setPrevious(article);
        }
      } catch (cause) {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError((cause as Error).message);
      }
    }
    void load();
    return () => controller.abort();
  }, [path, selected, post.version, onUnauthorized]);

  const same =
    previous?.title === post.title && previous.content === post.content;
  async function restore() {
    if (!previous || dirty || saving || same) return;
    setSaving(true);
    try {
      const { title, content } = previous;
      const saved = await request<BlogPost>(path, {
        method: "PUT",
        body: jsonBody({ title, content, version: post.version }),
      });
      onRestored(saved);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setSaving(false);
      setConfirming(false);
    }
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      <DialogContent className="grid h-[min(86dvh,44rem)] grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto] gap-0 overflow-hidden p-0 sm:max-w-4xl">
        <header className="flex items-center gap-2 border-b border-border px-4 py-5 pr-14 sm:pl-6">
          <History className="size-4" />
          <DialogTitle className="text-base font-semibold">
            历史记录
          </DialogTitle>
          <span className="text-xs text-muted-foreground">
            当前 v{post.version}
          </span>
        </header>
        <div className="flex min-h-0 min-w-0 flex-col sm:flex-row">
          {versions.length > 1 && (
            <nav
              aria-label="历史版本"
              className="flex shrink-0 gap-1 overflow-auto border-b border-border bg-muted/30 p-2 sm:w-48 sm:flex-col sm:border-r sm:border-b-0"
            >
              {versions.slice(1).map(({ version, updatedAt }) => (
                <button
                  type="button"
                  key={version}
                  aria-pressed={version === selected}
                  className="flex shrink-0 cursor-pointer flex-col gap-1 rounded-md px-3 py-2 text-left hover:bg-muted aria-pressed:bg-primary/10 aria-pressed:text-primary"
                  onClick={() => {
                    if (selected === version) return;
                    setPrevious(undefined);
                    setError("");
                    setSelected(version);
                  }}
                >
                  <span className="font-medium">v{version}</span>
                  <time
                    className="text-xs text-muted-foreground"
                    dateTime={updatedAt}
                  >
                    {date.format(new Date(updatedAt))}
                  </time>
                </button>
              ))}
            </nav>
          )}
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            {error && (
              <p className="p-4 text-destructive" role="alert">
                {error}
              </p>
            )}
            {versions.length === 1 ? (
              <p className="m-auto p-6 text-center text-muted-foreground">
                目前只有一个版本。修改并保存文章后，可在这里查看差异。
              </p>
            ) : previous ? (
              <>
                <div className="flex flex-wrap items-center gap-2 border-b border-border px-4 py-2 sm:px-6">
                  <span className="mr-auto font-medium">
                    v{previous.version}
                    {compare && " → v" + post.version}
                  </span>
                  {compare && !same && (
                    <span className="blog-diff flex gap-2 text-xs">
                      <del>删除</del>
                      <ins>新增</ins>
                    </span>
                  )}
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setCompare(!compare)}
                  >
                    {compare ? "查看原文" : "查看差异"}
                  </Button>
                </div>
                <article
                  ref={revealChange}
                  key={previous.version + String(compare)}
                  className="blog-diff min-h-0 overflow-auto scroll-py-10 p-4 leading-7 whitespace-pre-wrap wrap-anywhere sm:p-6"
                >
                  <h2 className="pb-4 text-lg font-semibold">
                    {compare ? (
                      <Diff before={previous.title} after={post.title} />
                    ) : (
                      previous.title
                    )}
                  </h2>
                  {compare ? (
                    <Diff before={previous.content} after={post.content} />
                  ) : (
                    previous.content
                  )}
                </article>
              </>
            ) : (
              !error && <PageLoading>正在加载历史记录…</PageLoading>
            )}
          </div>
        </div>
        {previous && (
          <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-border p-4 sm:px-6">
            <span className="mr-auto text-xs text-muted-foreground">
              {dirty
                ? "请先保存或放弃未保存的修改，再恢复版本。"
                : same
                  ? "与当前版本内容相同"
                  : "恢复后会生成新版本"}
            </span>
            <Button
              disabled={dirty || saving || same}
              onClick={() => setConfirming(true)}
            >
              <RotateCcw />
              恢复 v{previous.version}
            </Button>
          </footer>
        )}
        {confirming && previous && (
          <ConfirmDialog
            title={"恢复到 v" + previous.version + "？"}
            description="将用此版本的标题和正文生成新版本，保留所有历史记录。"
            action="确认恢复"
            busy={saving}
            onCancel={() => setConfirming(false)}
            onConfirm={restore}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}
