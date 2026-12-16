import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  ChevronDown,
} from "lucide-react";
import Modal from "./Modal";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { healthNewsSource, type HealthNews } from "../../shared/health";
import { healthLabels } from "./health";
import { handbook, healthLibrary } from "./healthLibrary";
import {
  dailyPicks,
  readingCount,
  readingGroups,
  type Reading,
  type Publication,
} from "./healthArticles";
import { healthSections } from "./SidebarQuickRail";
import {
  loadPublication,
  loadTranslation,
  loadLibrary,
} from "./healthPublication";
import { ApiError, request } from "./api";

interface ReadingProps {
  onUnauthorized: () => void;
}

type Cache = Map<string, ReactNode>;

function Reader({
  publication,
  cache,
  back,
  onUnauthorized,
}: ReadingProps & {
  publication: Publication;
  cache: Cache;
  back: () => void;
}) {
  const { url, label, entry, translation } = publication;
  const [translated, setTranslated] = useState(!!translation);
  const version = translated && translation ? translation : url;
  const positions = useRef(new Map<string, number>());
  const article = useRef<HTMLElement>(null);
  const [content, setContent] = useState(() => cache.get(version));
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (content || failed) return;
    const controller = new AbortController();
    const task = translated
      ? loadTranslation(version)
      : loadPublication(url, controller.signal);
    task
      .then((body) => {
        if (controller.signal.aborted) return;
        cache.set(version, body);
        setContent(body);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setFailed(true);
      });
    return () => controller.abort();
  }, [cache, content, failed, translated, url, version, onUnauthorized]);

  useLayoutEffect(() => {
    const el = article.current;
    if (!el) return;
    el.focus({ preventScroll: true });
    if (content) el.scrollTop = positions.current.get(version) ?? 0;
    if (entry && content)
      el.querySelector('[data-entry="' + entry + '"]')?.scrollIntoView({
        block: "start",
      });
  }, [content, entry, version]);

  return (
    <div className="health-reader">
      <div className="health-reader-bar">
        <button type="button" onClick={back}>
          <ArrowLeft size={16} aria-hidden="true" /> 返回目录
        </button>
        <span>{label}</span>
        {translation && (
          <button
            type="button"
            onClick={() => {
              if (article.current && content)
                positions.current.set(version, article.current.scrollTop);
              setFailed(false);
              setContent(cache.get(translated ? url : translation));
              setTranslated(!translated);
            }}
          >
            {translated ? "英文原文" : "中文译文"}
          </button>
        )}
      </div>
      <article
        ref={article}
        className="health-publication"
        tabIndex={0}
        lang={translation && !translated ? "en" : "zh-CN"}
        aria-label={label}
      >
        {translated && content && (
          <small className="health-translation-note">
            中文译文 · 原文由美国 {translation === "self-care" ? "NIMH" : "CDC"}{" "}
            免费提供。译文仅供参考，引用不代表原机构推荐本应用。
          </small>
        )}
        {content ??
          (failed ? (
            <div role="alert">
              暂时无法读取这份资料，请稍后再试。
              <button type="button" onClick={() => setFailed(false)}>
                重新加载
              </button>
            </div>
          ) : (
            <p role="status">正在载入{translated ? "译文" : "原文"}…</p>
          ))}
      </article>
    </div>
  );
}

function Chapter({
  story,
  cache,
  onUnauthorized,
}: ReadingProps & { story: Reading; cache: Cache }) {
  const [publication, setPublication] = useState<Publication>();
  const selectedButton = useRef<HTMLButtonElement | null>(null);
  useLayoutEffect(() => {
    if (!publication) selectedButton.current?.focus({ preventScroll: true });
  }, [publication]);

  function read(source: Publication) {
    return (event: React.MouseEvent<HTMLButtonElement>) => {
      selectedButton.current = event.currentTarget;
      setPublication(source);
    };
  }

  const references = useRef<HTMLElement>(null);
  const { kind, title, sections } = story;
  const { sources, topics } = healthLibrary[kind];
  return (
    <>
      {publication && (
        <Reader
          publication={publication}
          cache={cache}
          back={() => setPublication(undefined)}
          onUnauthorized={onUnauthorized}
        />
      )}
      <article hidden={!!publication} className="health-chapter" tabIndex={0}>
        <h2>{title}</h2>
        <button
          type="button"
          onClick={() => {
            references.current?.focus({ preventScroll: true });
            references.current?.scrollIntoView({ block: "start" });
          }}
        >
          查看原文、译文与条目 <ArrowDown size={14} aria-hidden="true" />
        </button>
        {sections.map(([heading, paragraph]) => (
          <section key={heading}>
            <h3>{heading}</h3>
            <p>{paragraph}</p>
          </section>
        ))}
        <footer ref={references} tabIndex={-1}>
          <h3>官方原文与中文译文</h3>
          {sources.map(([label, url, translation]) => (
            <button
              type="button"
              key={url}
              onClick={read({ url, label, translation })}
            >
              {label}
              {translation && <span>中 / 英</span>}
              <ChevronRight aria-hidden="true" size={15} />
            </button>
          ))}
          <h3>国家卫健委 · 健康素养 66 条</h3>
          <button
            type="button"
            onClick={read({ url: handbook, label: "国家卫健委 · 2024 年版" })}
          >
            《中国公民健康素养——基本知识与技能释义》（2024 年版）
            <ChevronRight aria-hidden="true" size={15} />
          </button>
          {topics.map(([number, page, subject]) => (
            <button
              type="button"
              key={number}
              onClick={read({
                url: handbook,
                entry: number,
                label: "国家卫健委 · 健康素养 66 条",
              })}
            >
              <span>第 {number} 条</span>
              {subject}
              <span>第 {page} 页</span>
              <ChevronRight aria-hidden="true" size={15} />
            </button>
          ))}
        </footer>
      </article>
    </>
  );
}

const groupIcons = Object.fromEntries(
  healthSections.map(([, name, Icon]) => [name, Icon]),
);

type DailyProps = ReadingProps & { today: string };

function LatestArticles({ today, onUnauthorized }: DailyProps) {
  const [news, setNews] = useState<HealthNews | null>();

  useEffect(() => {
    const controller = new AbortController();
    request<HealthNews | null>("/api/health-reading/latest", {
      signal: controller.signal,
    })
      .then(setNews)
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setNews(null);
      });
    return () => controller.abort();
  }, [today, onUnauthorized]);

  return (
    <aside className="health-news" aria-label="最新科普">
      <header>
        <h2>最新科普</h2>
        {news && news.checkedOn !== today && (
          <span>更新至 {news.checkedOn}</span>
        )}
        <a
          className="health-disclosure"
          href={healthNewsSource}
          target="_blank"
          rel="noreferrer"
        >
          北京市卫健委 · 健康生活 <ArrowUpRight size={16} aria-hidden="true" />
        </a>
      </header>
      {news && (
        <ul>
          {news.items.map(({ title, url, date }) => (
            <li key={url}>
              <a href={url} target="_blank" rel="noreferrer">
                <time dateTime={date}>{date}</time>
                {title}
                <ArrowUpRight size={15} aria-hidden="true" />
              </a>
            </li>
          ))}
        </ul>
      )}
      {news === null && <p>暂时无法获取新文章，可前往官网阅读。</p>}
    </aside>
  );
}

export default function HealthReading({ today, onUnauthorized }: DailyProps) {
  const cache = useRef<Cache>(new Map());
  const [showAll, setShowAll] = useState(false);
  const [selected, setSelected] = useState<Reading | Publication>();
  const [featured, ...picks] = dailyPicks(today);
  const FeaturedIcon = groupIcons[featured.group];
  const close = () => setSelected(undefined);

  useEffect(() => {
    // 预加载失败时，打开原文会重新请求并显示对应的错误。
    loadLibrary().catch((error) => {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
    });
  }, [onUnauthorized]);

  return (
    <section className="health-education" aria-label="健康科普">
      <header>
        <h2>健康科普</h2>
        <span>{showAll ? "全部 " + readingCount + " 篇" : "每日选读"}</span>
        <button
          type="button"
          className="health-disclosure"
          onClick={() => setShowAll(!showAll)}
        >
          {showAll ? "返回选读" : `全部 ${readingCount} 篇`}
          <ChevronRight size={16} aria-hidden="true" />
        </button>
      </header>
      {showAll ? (
        <div className="health-directory">
          {readingGroups.map(({ name, stories, publications }) => {
            const Icon = groupIcons[name];
            return (
              <section key={name} data-group={name}>
                <h3>
                  <Icon size={17} aria-hidden="true" />
                  {name}
                  <small>{stories.length} 篇专题</small>
                </h3>
                {stories.map((story) => (
                  <button
                    type="button"
                    key={story.title}
                    onClick={() => setSelected(story)}
                  >
                    <strong>{healthLabels[story.kind]}</strong>
                    <span>{story.title}</span>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                ))}
                <Collapsible>
                  <CollapsibleTrigger aria-label={name + "延伸阅读"}>
                    <strong>延伸阅读</strong>
                    <span>{publications.length} 篇</span>
                    <ChevronDown size={15} aria-hidden="true" />
                  </CollapsibleTrigger>
                  <CollapsibleContent>
                    {publications.map((publication) => (
                      <button
                        type="button"
                        key={publication.url}
                        onClick={() => setSelected(publication)}
                      >
                        <strong>
                          {publication.translation ? "中 / 英" : "中文"}
                        </strong>
                        <span>{publication.label}</span>
                        <ChevronRight size={15} aria-hidden="true" />
                      </button>
                    ))}
                  </CollapsibleContent>
                </Collapsible>
              </section>
            );
          })}
        </div>
      ) : (
        <div className="health-picks">
          <button
            type="button"
            className="health-feature"
            onClick={() => setSelected(featured)}
          >
            <span>
              <FeaturedIcon size={17} aria-hidden="true" />
              {healthLabels[featured.kind]}
            </span>
            <strong>{featured.title}</strong>
            <span>
              阅读专题
              <ArrowRight size={16} aria-hidden="true" />
            </span>
          </button>
          <div className="health-pick-list">
            {picks.map((story) => {
              const { group } = story;
              const Icon = groupIcons[group];
              return (
                <button
                  key={group}
                  type="button"
                  data-group={group}
                  onClick={() => setSelected(story)}
                >
                  <span>
                    <Icon size={20} aria-hidden="true" />
                  </span>
                  <strong>{healthLabels[story.kind]}</strong>
                  <span>{story.title}</span>
                  <ChevronRight size={16} aria-hidden="true" />
                </button>
              );
            })}
          </div>
        </div>
      )}
      <LatestArticles today={today} onUnauthorized={onUnauthorized} />
      {selected && (
        <Modal
          title={
            ("kind" in selected ? healthLabels[selected.kind] : "延伸阅读") +
            " · 健康科普"
          }
          wide
          onClose={close}
        >
          {"kind" in selected ? (
            <Chapter
              story={selected}
              cache={cache.current}
              onUnauthorized={onUnauthorized}
            />
          ) : (
            <Reader
              publication={selected}
              cache={cache.current}
              onUnauthorized={onUnauthorized}
              back={close}
            />
          )}
        </Modal>
      )}
    </section>
  );
}
