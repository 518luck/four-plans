import { createPortal } from "react-dom";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import PageLoading from "./PageLoading";
import { addDays } from "../../shared/planDates.mts";
import { dateLabel } from "./dateLabels";
import { Button } from "@/components/ui/button";
import { memo, useEffect, useId, useMemo, useState } from "react";
import { Plus } from "lucide-react";
import Markdown, { type MarkdownToJSX, RuleType } from "markdown-to-jsx/react";
import type { DiaryCardPage, PersonalDiaryCard } from "../../shared/contracts";
import { ApiError, request } from "./api";
import DiaryDateDial from "./DiaryDateDial";
import DatePicker from "./DatePicker";

const previewOptions: MarkdownToJSX.Options = {
  forceWrapper: true,
  disableParsingRawHTML: true,
  disableFrontmatter: true,
  renderRule(next, node, renderChildren, state) {
    if (node.type === RuleType.image) return node.alt;
    if (node.type === RuleType.link)
      return renderChildren(node.children, state);
    // Milkdown 用 <br /> 保存空段落。只处理普通文本，保留代码里的标记。
    if (node.type === RuleType.text && node.text.includes("<")) {
      const parts = node.text.split(/(<br[ \t]*\/?>)/i);
      if (parts.length > 1)
        return parts.map((part, index) =>
          index % 2 ? <br key={index} /> : part,
        );
    }
    return next();
  },
};
const sampleNote = "# 今天的记录\n\n- 记下一件完成的小事\n- 留一个想法给明天";

export const DiaryPreview = memo(function DiaryPreview({
  content,
}: {
  content: string;
}) {
  return <Markdown options={previewOptions}>{content}</Markdown>;
});

function monthLabel(month: string) {
  return `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5))} 月`;
}

function groupCards(
  cards: PersonalDiaryCard[],
  today: string,
  month: string | null,
) {
  const recent = addDays(today, -6);
  const groups = new Map<string, PersonalDiaryCard[]>();
  for (const card of cards) {
    const label =
      !month && card.date >= recent
        ? "最近 7 天"
        : monthLabel(card.date.slice(0, 7));
    const group = groups.get(label);
    if (group) group.push(card);
    else groups.set(label, [card]);
  }
  return groups;
}

type Props = {
  actionsContainer?: HTMLElement | null;
  monthContainer?: HTMLElement | null;
  forReference?: boolean;
  today: string;
  filter: string | null;
  active: boolean;
  onFilter: (filter: string | null) => void;
  onOpen: (card: PersonalDiaryCard) => void;
  onWrite: () => void;
  onUnauthorized: () => void;
};

export function useDiaryCards({
  active,
  month,
  date,
  keyword,
  onUnauthorized,
}: Pick<Props, "active" | "onUnauthorized"> & {
  month?: string | null;
  date?: string;
  keyword?: string;
}) {
  const [page, setPage] = useState<DiaryCardPage>();
  const [query, setQuery] = useState<{ before?: string; keep: number }>({
    keep: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!active) {
      // The calendar can now change entries on any previously loaded page.
      if (query.before) setQuery({ keep: 0 });
      return;
    }
    const controller = new AbortController();
    const { signal } = controller;
    const { before, keep } = query;
    setError("");
    setLoading(true);

    const params = new URLSearchParams();
    if (month) params.set("month", month);
    if (date) params.set("date", date);
    if (keyword) params.set("q", keyword);
    if (before) params.set("before", before);
    void request<DiaryCardPage>(`/api/diary/entries?${params}`, { signal })
      .then((result) => {
        if (signal.aborted) return;
        setPage((previous) => ({
          cards: [...(previous?.cards.slice(0, keep) ?? []), ...result.cards],
          nextBefore: result.nextBefore,
        }));
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      })
      .finally(() => {
        if (!signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [active, month, date, keyword, onUnauthorized, query]);

  return {
    page,
    loading,
    error,
    reset() {
      setPage(undefined);
      setQuery({ keep: 0 });
      setLoading(true);
      setError("");
    },
    retry: () => setQuery({ ...query }),
    more() {
      if (page?.nextBefore)
        setQuery({ before: page.nextBefore, keep: page.cards.length });
    },
  };
}

export function DiaryPaging({
  results,
}: {
  results: ReturnType<typeof useDiaryCards>;
}) {
  const { page, loading, error, retry, more } = results;
  return (
    <>
      {error && (
        <p className="mascot-diary-status" role="alert">
          {error}{" "}
          <Button
            variant="ghost"
            type="button"
            className="ai-chat-link"
            onClick={retry}
          >
            重新读取
          </Button>
        </p>
      )}
      {page?.nextBefore && !error && (
        <Button
          variant="outline"
          type="button"
          className="diary-gallery-more"
          disabled={loading}
          onClick={more}
        >
          {loading ? "正在读取…" : "查看更早的日记"}
        </Button>
      )}
    </>
  );
}

export default function DiaryGallery({
  actionsContainer,
  monthContainer,
  forReference,
  today,
  filter,
  active,
  onFilter,
  onOpen,
  onWrite,
  onUnauthorized,
}: Props) {
  const previewPrefix = useId();
  const desktop = useMediaQuery("(width > 900px)", { noSsr: true });
  const date = filter?.length === 10 ? filter : undefined;
  const month = filter?.slice(0, 7) ?? null;
  const future = !!filter && filter > today;
  const results = useDiaryCards({
    active: active && !future,
    month: date ? null : month,
    date,
    onUnauthorized,
  });
  const { page, loading, error } = results;
  const currentMonth = today.slice(0, 7);
  const groups = useMemo(
    () => groupCards(page?.cards ?? [], today, month),
    [page?.cards, today, month],
  );
  const empty = future || (page?.cards.length === 0 && !error);

  function changeFilter(value: string | null) {
    const next = value || null;
    if (next === filter) return;
    results.reset();
    onFilter(next);
  }

  const monthPicker = (
    <DatePicker
      type="month"
      label="按月查看日记"
      hideLabel
      placeholder="按月查看"
      required={false}
      value={month ?? ""}
      max={currentMonth}
      onChange={changeFilter}
    />
  );
  const actions = (
    <div className="diary-gallery-actions">
      {(forReference || !desktop) && monthPicker}
      {month && (
        <Button
          variant="outline"
          type="button"
          aria-label="全部日记"
          onClick={() => changeFilter(null)}
        >
          <span>
            全部<span className="max-[350px]:hidden">日记</span>
          </span>
        </Button>
      )}
      <Button type="button" onClick={onWrite}>
        <Plus data-icon="inline-start" /> 写日记
      </Button>
    </div>
  );
  return (
    <>
      {forReference ? (
        <header className="diary-wall-heading">{actions}</header>
      ) : (
        <>
          <h1 className="sr-only">我的日记</h1>
          {actionsContainer && createPortal(actions, actionsContainer)}
        </>
      )}
      <div className={forReference ? undefined : "diary-archive"}>
        {!forReference && (
          <DiaryDateDial
            sidebar={
              desktop && monthContainer
                ? { container: monthContainer, monthPicker }
                : null
            }
            filter={filter}
            today={today}
            active={active}
            onSelect={changeFilter}
            onUnauthorized={onUnauthorized}
          />
        )}
        <div className={forReference ? undefined : "diary-results"}>
          {date && (
            <div className="mb-3 flex items-center gap-3">
              <h2 className="font-semibold">
                {monthLabel(date.slice(0, 7))} {Number(date.slice(8))} 日
              </h2>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => changeFilter(month)}
              >
                查看整月
              </Button>
            </div>
          )}
          {!future && loading && !page && (
            <PageLoading>正在读取日记…</PageLoading>
          )}
          {empty && forReference && (
            <p className="mascot-diary-status">
              {month
                ? "这个月还没有日记。"
                : "还没有日记，写下达成目标的这一天吧。"}
            </p>
          )}
          {empty && !forReference && filter && (
            <p className="mascot-diary-status">
              {date
                ? "这一天还没有日记。"
                : monthLabel(filter) + "还没有日记。"}
            </p>
          )}
          {empty && !forReference && !filter && (
            <section
              className="diary-gallery-group"
              aria-labelledby="diary-empty-heading"
            >
              <h2 id="diary-empty-heading">最近 7 天</h2>
              <ul className="diary-gallery-grid">
                <li>
                  <div
                    className="diary-gallery-preview diary-markdown"
                    aria-hidden="true"
                  >
                    <DiaryPreview content={sampleNote} />
                  </div>
                  <div className="diary-gallery-caption">
                    <span>Markdown 排版示例</span>
                    <small>
                      行首输入 <code>#</code> 加空格，生成标题
                    </small>
                  </div>
                </li>
              </ul>
            </section>
          )}
          {Array.from(groups, ([label, cards]) => (
            <section
              className="diary-gallery-group"
              key={label}
              aria-label={label}
            >
              {!date && <h2>{label}</h2>}
              <ul className="diary-gallery-grid">
                {cards.map((card) => {
                  const { id, date, preview } = card;
                  const previewId = `${previewPrefix}-${id}`;
                  return (
                    <li key={id} className="diary-gallery-card">
                      <div
                        id={previewId}
                        className="diary-gallery-preview diary-markdown"
                        inert
                      >
                        <DiaryPreview content={preview} />
                      </div>
                      <Button
                        variant="ghost"
                        type="button"
                        className="diary-gallery-caption"
                        aria-describedby={previewId}
                        onClick={() => onOpen(card)}
                      >
                        <time dateTime={date} title={date}>
                          {date === today ? "今天 · " : ""}
                          {dateLabel(date, true)}
                        </time>
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
          {!future && <DiaryPaging results={results} />}
        </div>
      </div>
    </>
  );
}
