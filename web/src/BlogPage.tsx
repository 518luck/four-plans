import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ChevronRight,
  FileText,
  Library,
  Pencil,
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
import BlogEditor from "./BlogEditor";
import ConfirmDialog from "./ConfirmDialog";
import { DiaryPreview } from "./DiaryGallery";
import PageLoading from "./PageLoading";
import { taskMarkdownText } from "./taskMarkdown";
import "./mascot-diary.css";
import "./blog.css";

const date = new Intl.DateTimeFormat("zh-CN", {
  dateStyle: "long",
  timeZone: "Asia/Shanghai",
});

export default function BlogPage({
  navigationContainer,
  onUnauthorized,
}: {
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
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busy, setBusy] = useState(false);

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
    setPost(article);
    setError("");
    top.current?.scrollIntoView({ block: "start" });
  }

  async function openPost(id: number) {
    setBusy(true);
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
    <section ref={top} className="pt-[var(--workspace-section-top)] pb-10">
      {navigationContainer &&
        createPortal(
          <>
            <Button
              variant="ghost"
              className={post ? "nav-item" : "nav-item active"}
              aria-current={!post ? "page" : undefined}
              disabled={busy || editing}
              onClick={() => {
                setQuery("");
                show(null);
              }}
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
                  disabled={busy || editing}
                  aria-current={active ? "page" : undefined}
                  onClick={() => void openPost(item.id)}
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
      <header className="flex flex-wrap items-center gap-2.5 border-b border-border pb-3">
        {editing ? (
          <h1 className="flex-1 text-2xl font-semibold">
            {post ? "编辑文章" : "写文章"}
          </h1>
        ) : post ? (
          <>
            <Button
              variant="ghost"
              className="mr-auto"
              disabled={busy}
              onClick={() => show(null)}
            >
              <ArrowLeft />
              {query ? "搜索结果" : "全部文章"}
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => setEditing(true)}
            >
              <Pencil />
              编辑
            </Button>
            <Button
              variant="ghost"
              size="icon"
              aria-label="删除文章"
              disabled={busy}
              onClick={() => setDeleting(true)}
            >
              <Trash2 />
            </Button>
          </>
        ) : (
          <>
            <h1 className="flex-1 text-2xl font-semibold">我的博客</h1>
            <InputGroup className="order-last sm:order-none sm:w-60">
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
            <Button disabled={busy} onClick={() => setEditing(true)}>
              <Plus />
              写文章
            </Button>
          </>
        )}
      </header>
      {error && (
        <p role="alert" className="mt-4 text-sm text-destructive">
          {error}
        </p>
      )}
      {editing ? (
        <BlogEditor
          key={post?.id ?? "new"}
          post={post}
          onClose={() => setEditing(false)}
          onUnauthorized={onUnauthorized}
          onSaved={(saved) => {
            setEditing(false);
            setQuery("");
            show(saved);
            setRefresh((x) => x + 1);
          }}
        />
      ) : post ? (
        <article className="mx-auto max-w-3xl pt-8 wrap-anywhere">
          <h1 className="text-2xl font-semibold sm:text-3xl">{post.title}</h1>
          <p className="pt-2 pb-4 text-sm text-muted-foreground">
            更新于{" "}
            <time dateTime={post.updatedAt}>
              {date.format(new Date(post.updatedAt))}
            </time>
          </p>
          <div className="diary-markdown blog-content">
            <DiaryPreview content={post.content} />
          </div>
        </article>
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
                onClick={() => void openPost(item.id)}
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
            : "还没有文章，点「写文章」记录第一篇。"}
        </p>
      )}
      {deleting && post && (
        <ConfirmDialog
          title={"删除「" + post.title + "」？"}
          description="文章删除后无法恢复。"
          action="删除"
          busy={busy}
          onCancel={() => setDeleting(false)}
          onConfirm={remove}
        />
      )}
    </section>
  );
}
