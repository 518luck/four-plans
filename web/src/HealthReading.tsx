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
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { guideGroups, type Guide } from "./healthGuides";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import type { HealthArticle } from "../../shared/health";
import { HealthArchive, LatestArticles, useHealthNews } from "./HealthArchive";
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
  loadArchived,
  loadTranslation,
  loadLibrary,
} from "./healthPublication";
import { ApiError } from "./api";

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
  publication: Publication | Guide;
  cache: Cache;
  back: () => void;
}) {
  const { url, label, entry, translation, archived } = publication;
  const guide = "publisher" in publication ? publication : undefined;
  const officialUrl =
    translation === "self-care"
      ? "https://www.nimh.nih.gov/health/topics/caring-for-your-mental-health"
      : url;
  const [translated, setTranslated] = useState(!!translation);
  const version = translated && translation ? translation : url;
  const positions = useRef(new Map<string, number>());
  const article = useRef<HTMLElement>(null);
  const [content, setContent] = useState(() =>
    archived ? undefined : cache.get(version),
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (content || failed) return;
    const controller = new AbortController();
    const task = archived
      ? loadArchived(archived, controller.signal)
      : translated
        ? loadTranslation(version)
        : loadPublication(url, controller.signal);
    task
      .then((body) => {
        if (controller.signal.aborted) return;
        if (!archived) cache.set(version, body);
        setContent(body);
      })
      .catch((error) => {
        if (controller.signal.aborted) return;
        if (error instanceof ApiError && error.status === 401) onUnauthorized();
        else setFailed(true);
      });
    return () => controller.abort();
  }, [
    archived,
    cache,
    content,
    failed,
    translated,
    url,
    version,
    onUnauthorized,
  ]);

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
        {(archived || guide) && (
          <a
            className="health-disclosure"
            href={officialUrl}
            target="_blank"
            rel="noreferrer"
          >
            官网原文 <ArrowUpRight size={15} aria-hidden="true" />
          </a>
        )}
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
            站内译文 · 原文由美国 {translation === "self-care" ? "NIMH" : "CDC"}{" "}
            免费提供。译文仅供参考，引用不代表原机构推荐本应用。
          </small>
        )}
        {content && guide?.headings && (!translation || translated) && (
          <nav className="health-guide-links" aria-label="直达章节">
            {guide.headings.map((heading) => (
              <button
                type="button"
                key={heading}
                onClick={() => {
                  const target = Array.from(
                    article.current!.querySelectorAll("h2, h3"),
                  ).find((el) => el.textContent?.trim() === heading);
                  target?.scrollIntoView({ block: "start" });
                }}
              >
                <ArrowDown size={14} aria-hidden="true" />
                {heading}
              </button>
            ))}
          </nav>
        )}
        {content ??
          (failed ? (
            <div role="alert">
              {archived
                ? "暂时无法读取这篇综述，如已更新，请刷新页面获取最新目录。"
                : "暂时无法读取这份资料，请稍后再试。"}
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

export default function HealthReading({ today, onUnauthorized }: DailyProps) {
  const cache = useRef<Cache>(new Map());
  const [view, setView] = useState("健康指南");
  const directory = useRef<HTMLHeadingElement>(null);
  const [selected, setSelected] = useState<Reading | Publication | Guide>();
  const [featured, ...picks] = dailyPicks(today);
  const FeaturedIcon = groupIcons[featured.group];
  const close = () => setSelected(undefined);
  const news = useHealthNews(today, onUnauthorized);
  const reviewCount = Object.values(news?.counts ?? {}).reduce(
    (a, b) => a + b,
    0,
  );
  const open = (archived: HealthArticle) =>
    setSelected({ archived, url: archived.url, label: archived.title });

  useEffect(() => {
    // 预加载失败时，打开原文会重新请求并显示对应的错误。
    loadLibrary().catch((error) => {
      if (error instanceof ApiError && error.status === 401) onUnauthorized();
    });
  }, [onUnauthorized]);

  return (
    <section className="health-education" aria-label="循证健康知识库">
      <header>
        <h2>循证健康知识库</h2>
        <ToggleGroup
          variant="outline"
          size="sm"
          spacing={0}
          value={[view]}
          onValueChange={([key]) => {
            if (key) setView(String(key));
          }}
          aria-label="知识库内容"
          className="ml-auto"
        >
          {["健康指南", "专题阅读", "研究资料"].map((name) => (
            <ToggleGroupItem value={name} key={name}>
              {name}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </header>
      {view === "健康指南" && (
        <div className="health-directory">
          {guideGroups.map(({ name, guides }) => {
            const Icon = groupIcons[name];
            return (
              <section key={name} data-group={name}>
                <h3>
                  <Icon size={17} aria-hidden="true" />
                  {name}
                </h3>
                {guides.map((item) => (
                  <button
                    className="health-guide"
                    type="button"
                    key={item.kind}
                    onClick={() => setSelected(item)}
                  >
                    <strong>{healthLabels[item.kind]}</strong>
                    <span>{item.question}</span>
                    <small>
                      {item.publisher} ·{" "}
                      {item.translation ? "站内译文" : "原文"}
                    </small>
                    <ChevronRight size={15} aria-hidden="true" />
                  </button>
                ))}
              </section>
            );
          })}
        </div>
      )}
      {view === "研究资料" && (
        <>
          <LatestArticles
            news={news}
            open={open}
            browse={() => {
              directory.current?.focus();
              directory.current?.scrollIntoView({ block: "start" });
            }}
          />
          {reviewCount > 0 && (
            <>
              <h3 ref={directory} tabIndex={-1}>
                分类目录 · {reviewCount} 篇综述
              </h3>
              <div className="health-directory">
                {readingGroups.map(({ name }) => {
                  const Icon = groupIcons[name];
                  return (
                    <section key={name} data-group={name}>
                      <h3>
                        <Icon size={17} aria-hidden="true" />
                        {name}
                      </h3>
                      {news?.counts[name] ? (
                        <HealthArchive
                          key={news.checkedAt}
                          name={name}
                          count={news.counts[name]}
                          open={open}
                          onUnauthorized={onUnauthorized}
                        />
                      ) : (
                        <p>暂无综述</p>
                      )}
                    </section>
                  );
                })}
              </div>
            </>
          )}
        </>
      )}
      {view === "专题阅读" && (
        <>
          <header className="health-basic">
            <h3>分类目录</h3>
            <span>站内解读和延伸阅读共 {readingCount} 篇</span>
          </header>
          <div className="health-directory">
            {readingGroups.map(({ name, stories, publications }) => {
              const Icon = groupIcons[name];
              return (
                <section key={name} data-group={name}>
                  <h3>
                    <Icon size={17} aria-hidden="true" />
                    {name}
                  </h3>
                  <Collapsible>
                    <CollapsibleTrigger aria-label={name + "站内解读"}>
                      <strong>站内解读</strong>
                      <span>{stories.length} 篇</span>
                      <ChevronDown size={15} aria-hidden="true" />
                    </CollapsibleTrigger>
                    <CollapsibleContent>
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
                    </CollapsibleContent>
                  </Collapsible>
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
          <header className="health-basic">
            <h3>每日选读</h3>
            <span>站内解读</span>
          </header>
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
        </>
      )}
      {selected && (
        <Modal
          title={
            "publisher" in selected
              ? healthLabels[selected.kind] +
                " · " +
                selected.publisher +
                (selected.translation ? " · 站内译文" : " · 原文")
              : "kind" in selected
                ? healthLabels[selected.kind] + " · 站内解读"
                : selected.archived
                  ? selected.archived.category + " · 系统综述"
                  : "延伸阅读"
          }
          onClose={close}
        >
          {"sections" in selected ? (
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
