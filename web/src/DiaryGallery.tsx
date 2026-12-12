import { addDays } from "../../shared/planDates.mts";
import { dateLabel } from "./dateLabels";
import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import { Plus } from "lucide-react";
import Markdown, { type MarkdownToJSX, RuleType } from "markdown-to-jsx/react";
import type { DiaryCardPage, PersonalDiaryCard } from "../../shared/contracts";
import { ApiError, request } from "./api";
import DatePicker from "./DatePicker";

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
const sampleNote = "# 今天的记录\n\n- 记下一件完成的小事\n- 留一个想法给明天";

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
  title: string;
  today: string;
  month: string | null;
  active: boolean;
  onMonth: (month: string | null) => void;
  onOpen: (card: PersonalDiaryCard) => void;
  onWrite: () => void;
  onUnauthorized: () => void;
};

export default function DiaryGallery({
  title,
  today,
  month,
  active,
  onMonth,
  onOpen,
  onWrite,
  onUnauthorized,
}: Props) {
  const [page, setPage] = useState<DiaryCardPage>();
  const [query, setQuery] = useState<{ before?: string; keep: number }>({
    keep: 0,
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    const { before, keep } = query;
    setError("");
    setLoading(true);

    const params = new URLSearchParams();
    if (month) params.set("month", month);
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
  }, [active, month, onUnauthorized, query]);

  const currentMonth = today.slice(0, 7);
  const groups = groupCards(page?.cards ?? [], today, month);
  const empty = page?.cards.length === 0 && !error;

  function changeMonth(value: string | null) {
    const nextMonth = value || null;
    if (nextMonth === month) return;
    setPage(undefined);
    setQuery({ keep: 0 });
    setLoading(true);
    setError("");
    onMonth(nextMonth);
  }

  return (
    <>
      <header className="diary-wall-heading">
        <h1>{title}</h1>
        <div className="diary-gallery-actions">
          <DatePicker
            type="month"
            label="按月查看日记"
            hideLabel
            placeholder="按月查看"
            required={false}
            value={month ?? ""}
            max={currentMonth}
            onChange={changeMonth}
          />
          {month && (
            <Button
              variant="outline"
              type="button"
              aria-label="全部日记"
              onClick={() => changeMonth(null)}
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
      </header>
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
            {cards.map((card) => {
              const { id, date, preview } = card;
              const previewId = `diary-preview-${id}`;
              return (
                <li key={id} className="diary-gallery-card">
                  <div
                    id={previewId}
                    className="diary-gallery-preview diary-markdown"
                    inert
                  >
                    <Markdown options={previewOptions}>{preview}</Markdown>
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
      {error && (
        <p className="mascot-diary-status" role="alert">
          {error}{" "}
          <Button
            variant="ghost"
            type="button"
            className="ai-chat-link"
            onClick={() => setQuery({ ...query })}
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
          onClick={() =>
            setQuery({
              before: page.nextBefore ?? undefined,
              keep: page.cards.length,
            })
          }
        >
          {loading ? "正在读取…" : "查看更早的日记"}
        </Button>
      )}
    </>
  );
}
