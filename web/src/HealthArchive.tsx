import { useEffect, useState } from "react";
import { ArrowUpRight, ChevronDown, ChevronRight } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  healthArticlePageSize,
  healthNewsSource,
  type HealthArticle,
  type HealthNews,
} from "../../shared/health";
import { ApiError, request } from "./api";

type OpenArticle = (article: HealthArticle) => void;

export function useHealthNews(today: string, onUnauthorized: () => void) {
  const [news, setNews] = useState<HealthNews | null>();
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    function refresh() {
      request<HealthNews>("/api/health-reading/latest", { signal })
        .then((data) => {
          if (!signal.aborted) setNews(data);
        })
        .catch((error) => {
          if (signal.aborted) return;
          if (error instanceof ApiError && error.status === 401)
            onUnauthorized();
          else setNews((previous) => previous ?? null);
        });
    }
    refresh();
    const delay = Date.parse(today + "T18:05:00+08:00") - Date.now();
    const timer = delay > 0 ? window.setTimeout(refresh, delay) : undefined;
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [today, onUnauthorized]);
  return news;
}

export function LatestArticles({
  news,
  open,
  browse,
}: {
  news: HealthNews | null | undefined;
  browse: () => void;
  open: OpenArticle;
}) {
  return (
    <aside className="health-news" aria-label="最新入库">
      <header>
        <h2>最新入库</h2>
        <a
          className="health-disclosure"
          href={healthNewsSource}
          target="_blank"
          rel="noreferrer"
        >
          北京市卫健委 · 健康生活 <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </header>
      {news && news.items.length > 0 && (
        <ul>
          {news.items.map((item) => (
            <li key={item.id} data-group={item.category}>
              <button type="button" onClick={() => open(item)}>
                <span>{item.category}</span>
                {item.title}
                <time dateTime={item.date}>{item.date.slice(5)}</time>
              </button>
            </li>
          ))}
        </ul>
      )}
      {news?.checkedAt && (
        <footer>
          <span>上次同步 {news.checkedAt}</span>
          <button className="health-disclosure" type="button" onClick={browse}>
            查看分类书库 <ChevronRight size={15} aria-hidden="true" />
          </button>
        </footer>
      )}
      {news !== undefined && !news?.checkedAt && (
        <p>暂时无法同步，可前往官网阅读。</p>
      )}
    </aside>
  );
}

interface ArchiveProps {
  name: string;
  count: number;
  open: OpenArticle;
  onUnauthorized: () => void;
}

function ArchivePage({ name, count, open, onUnauthorized }: ArchiveProps) {
  const [page, setPage] = useState(0);
  const [items, setItems] = useState<HealthArticle[] | null>();
  const pages = Math.ceil(count / healthArticlePageSize);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const params = new URLSearchParams({ category: name, page: String(page) });
    request<HealthArticle[]>("/api/health-reading/articles?" + params, {
      signal,
    })
      .then((data) => {
        if (!signal.aborted) setItems(data);
      })
      .catch((error) => {
        if (signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setItems(null);
      });
    return () => controller.abort();
  }, [name, page, onUnauthorized]);
  return (
    <>
      {pages > 1 && (
        <div className="health-archive-pages">
          <button
            type="button"
            disabled={page === 0}
            onClick={() => {
              setItems(undefined);
              setPage(page - 1);
            }}
          >
            上一页
          </button>
          <span>
            {page + 1} / {pages}
          </span>
          <button
            type="button"
            disabled={page === pages - 1}
            onClick={() => {
              setItems(undefined);
              setPage(page + 1);
            }}
          >
            下一页
          </button>
        </div>
      )}
      {items ? (
        items.map((item) => (
          <button
            type="button"
            key={item.id}
            className="health-archive-item"
            onClick={() => open(item)}
          >
            <time dateTime={item.date}>{item.date}</time>
            <span>{item.title}</span>
            <ChevronRight size={15} aria-hidden="true" />
          </button>
        ))
      ) : (
        <p role="status">
          {items === null ? "读取失败，请收起后重新展开。" : "正在读取书库…"}
        </p>
      )}
    </>
  );
}

export function HealthArchive(props: ArchiveProps) {
  return (
    <Collapsible>
      <CollapsibleTrigger aria-label={props.name + "卫健委科普"}>
        <strong>卫健委</strong>
        <span>{props.count} 篇</span>
        <ChevronDown size={15} aria-hidden="true" />
      </CollapsibleTrigger>
      <CollapsibleContent>
        <ArchivePage {...props} />
      </CollapsibleContent>
    </Collapsible>
  );
}
