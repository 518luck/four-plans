import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowDown, ArrowLeft, ChevronRight } from "lucide-react";
import Modal from "./Modal";
import { healthGroups, healthLabels } from "./health";
import {
  chineseOriginals,
  handbook,
  healthLibrary,
  type HealthTopic,
} from "./healthLibrary";
import { healthSections } from "./SidebarQuickRail";
import {
  loadPublication,
  loadTranslation,
  prepareOriginal,
} from "./healthPublication";
import { missingBooks } from "./healthBooks";
import { ApiError } from "./api";

interface ReadingProps {
  onUnauthorized: () => void;
}

interface Publication {
  url: string;
  label: string;
  entry?: number;
  translation?: string;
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
  kind,
  cache,
  onUnauthorized,
}: ReadingProps & { kind: HealthTopic; cache: Cache }) {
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
  const { title, sections, sources, topics } = healthLibrary[kind];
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

export default function HealthReading({ onUnauthorized }: ReadingProps) {
  const cache = useRef<Cache>(new Map());
  const [selected, setSelected] = useState<HealthTopic>();
  const [preparing, setPreparing] = useState(true);
  const [missing, setMissing] = useState(
    () => missingBooks(chineseOriginals).length,
  );

  useEffect(() => {
    if (!preparing) return;
    let active = true;
    const downloads = missingBooks(chineseOriginals).map(prepareOriginal);
    Promise.allSettled(downloads).then((results) => {
      if (!active) return;
      if (
        results.some(
          (result) =>
            result.status === "rejected" &&
            result.reason instanceof ApiError &&
            result.reason.status === 401,
        )
      )
        onUnauthorized();
      setMissing(missingBooks(chineseOriginals).length);
      setPreparing(false);
    });
    return () => {
      active = false;
    };
  }, [preparing, onUnauthorized]);

  return (
    <section className="health-education" aria-label="健康科普">
      <header>
        <h2>健康科普</h2>
        <span role="status">
          {missing === 0 ? (
            `${chineseOriginals.size} 份中文原文已存至本机`
          ) : preparing ? (
            "正在保存中文原文…"
          ) : (
            <>
              {missing} 份原文未保存{" "}
              <button type="button" onClick={() => setPreparing(true)}>
                重试
              </button>
            </>
          )}
        </span>
      </header>
      <div>
        {healthSections.map(([, name, Icon]) => (
          <section key={name} data-group={name}>
            <h3>
              <Icon size={17} aria-hidden="true" />
              {name}
            </h3>
            {healthGroups[name].map((kind) => (
              <button
                type="button"
                key={kind}
                onClick={() => setSelected(kind)}
              >
                <strong>{healthLabels[kind]}</strong>
                <span>{healthLibrary[kind].title}</span>
                <ChevronRight size={15} aria-hidden="true" />
              </button>
            ))}
          </section>
        ))}
      </div>
      {selected && (
        <Modal
          title={healthLabels[selected] + " · 健康科普"}
          wide
          onClose={() => {
            setSelected(undefined);
            if (missing) setMissing(missingBooks(chineseOriginals).length);
          }}
        >
          <Chapter
            kind={selected}
            cache={cache.current}
            onUnauthorized={onUnauthorized}
          />
        </Modal>
      )}
    </section>
  );
}
