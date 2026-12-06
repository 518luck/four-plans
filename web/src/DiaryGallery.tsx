import { useEffect, useState } from "react";
import { CalendarDays, Plus } from "lucide-react";
import Markdown, { type MarkdownToJSX, RuleType } from "markdown-to-jsx/react";
import type { DiaryCard, DiaryCardPage } from "../../shared/contracts";
import { addDays, ApiError, dateLabel, request } from "./api";

const previewOptions: MarkdownToJSX.Options = {
  forceWrapper: true,
  disableParsingRawHTML: true,
  disableFrontmatter: true,
  renderRule(next, node, renderChildren, state) {
    if (node.type === RuleType.image) return node.alt;
    if (node.type === RuleType.link)
      return renderChildren(node.children, state);
    return next();
  },
};
const titleOptions: MarkdownToJSX.Options = {
  ...previewOptions,
  forceInline: true,
  wrapper: "span",
};
const sampleNote = "# 今天的记录\n\n- 记下一件完成的小事\n- 留一个想法给明天";

function monthLabel(month: string) {
  return `${Number(month.slice(0, 4))} 年 ${Number(month.slice(5))} 月`;
}

function groupCards(cards: DiaryCard[], today: string, month: string | null) {
  const recent = addDays(today, -6);
  const groups = new Map<string, DiaryCard[]>();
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
  today: string;
  month: string | null;
  active: boolean;
  onMonth: (month: string | null) => void;
  onOpen: (date: string) => void;
  onUnauthorized: () => void;
};

export default function DiaryGallery({
  today,
  month,
  active,
  onMonth,
  onOpen,
  onUnauthorized,
}: Props) {
  const [page, setPage] = useState<DiaryCardPage>();
  const [query, setQuery] = useState<{ before?: string }>({});
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { before } = query;
    setError("");
    setLoading(true);

    const load = month
      ? request<DiaryCard[]>(`/api/diary?month=${month}`, { signal }).then(
          (cards) => ({ cards, nextBefore: null }),
        )
      : request<DiaryCardPage>(
          before ? `/api/diary/entries?before=${before}` : "/api/diary/entries",
          { signal },
        );
    void load
      .then((result) => {
        if (signal.aborted) return;
        setPage((previous) =>
          before && previous
            ? {
                cards: [
                  ...previous.cards.filter((card) => card.date >= before),
                  ...result.cards,
                ],
                nextBefore: result.nextBefore,
              }
            : result,
        );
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
  }, [active, month, onUnauthorized, query]);

  const currentMonth = today.slice(0, 7);
  const groups = groupCards(page?.cards ?? [], today, month);
  const empty = page?.cards.length === 0 && !error;
  const writeDate = month && month !== currentMonth ? `${month}-01` : today;
  return (
    <>
      <div className="diary-wall-toolbar">
        <div className="diary-month-nav">
          <label className="diary-month-picker button secondary">
            <CalendarDays size={15} aria-hidden="true" />
            {month ? monthLabel(month) : "按月查看"}
            <input
              type="month"
              aria-label="按月查看日记"
              value={month ?? ""}
              min="0001-01"
              max={currentMonth}
              onChange={(event) => {
                const value = event.target.value;
                if (event.target.validity.valid) onMonth(value || null);
              }}
            />
          </label>
          {month && (
            <button
              type="button"
              className="button secondary"
              onClick={() => onMonth(null)}
            >
              全部日记
            </button>
          )}
        </div>
        {!empty && (
          <button
            type="button"
            className="button primary"
            onClick={() => onOpen(writeDate)}
          >
            <Plus size={16} /> 写日记
          </button>
        )}
      </div>
      {loading && !page && (
        <p className="mascot-diary-status" role="status">
          正在读取日记…
        </p>
      )}
      {empty && (
        <section
          className="diary-gallery-group"
          aria-labelledby="diary-empty-heading"
        >
          <h2 id="diary-empty-heading">
            {month ? monthLabel(month) : "最近 7 天"}
          </h2>
          <ul className="diary-gallery-grid">
            <li className="diary-gallery-card">
              <div
                className="diary-gallery-preview diary-gallery-create"
                aria-hidden="true"
              >
                <Plus size={22} strokeWidth={1.7} />
              </div>
              <button
                type="button"
                className="diary-gallery-caption"
                onClick={() => onOpen(writeDate)}
              >
                {month ? "写日记" : "写第一篇日记"}
                <time dateTime={writeDate}>{dateLabel(writeDate, true)}</time>
              </button>
            </li>
            <li>
              <div
                className="diary-gallery-preview diary-markdown"
                aria-hidden="true"
              >
                <Markdown options={previewOptions}>{sampleNote}</Markdown>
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
        <section className="diary-gallery-group" key={label} aria-label={label}>
          <h2>{label}</h2>
          <ul className="diary-gallery-grid">
            {cards.map(({ date, preview }) => {
              const title = preview
                .split("\n", 1)[0]
                .replace(/^#{1,6}\s+/, "")
                .replace(/\s+#+\s*$/, "");
              return (
                <li key={date} className="diary-gallery-card">
                  <div className="diary-gallery-preview diary-markdown" inert>
                    <Markdown options={previewOptions}>{preview}</Markdown>
                  </div>
                  <button
                    type="button"
                    className="diary-gallery-caption"
                    onClick={() => onOpen(date)}
                  >
                    <Markdown options={titleOptions}>
                      {title || "日记"}
                    </Markdown>
                    <time dateTime={date} title={date}>
                      {date === today ? "今天 · " : ""}
                      {dateLabel(date, true)}
                    </time>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {error && (
        <p className="mascot-diary-status" role="alert">
          {error}{" "}
          <button
            type="button"
            className="ai-chat-link"
            onClick={() => setQuery({ ...query })}
          >
            重新读取
          </button>
        </p>
      )}
      {page?.nextBefore && !error && (
        <button
          type="button"
          className="button secondary diary-gallery-more"
          disabled={loading}
          onClick={() => setQuery({ before: page.nextBefore ?? undefined })}
        >
          {loading ? "正在读取…" : "查看更早的日记"}
        </button>
      )}
    </>
  );
}
