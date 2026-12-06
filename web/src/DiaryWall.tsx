import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  PenLine,
  Plus,
} from "lucide-react";
import type { DiaryCard } from "../../shared/contracts";
import { ApiError, request } from "./api";

const weekday = new Intl.DateTimeFormat("zh-CN", {
  weekday: "long",
  timeZone: "UTC",
});

function shiftMonth(month: string, offset: number) {
  const first = new Date(month + "-01T12:00:00Z");
  first.setUTCMonth(first.getUTCMonth() + offset);
  return first.toISOString().slice(0, 7);
}

type Props = {
  endpoint: "/api/diary" | "/api/assistant/diary";
  month: string;
  today: string;
  active: boolean;
  onMonth: (value: string) => void;
  onOpen: (date: string) => void;
  onUnauthorized: () => void;
};

export default function DiaryWall({
  endpoint,
  month,
  today,
  active,
  onMonth,
  onOpen,
  onUnauthorized,
}: Props) {
  const personal = endpoint === "/api/diary";
  const [page, setPage] = useState<{
    month: string;
    cards: DiaryCard[];
  }>();
  const entries = page?.month === month ? page.cards : undefined;
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    setError("");
    void request<DiaryCard[]>(`${endpoint}?month=${month}`, {
      signal: controller.signal,
    })
      .then((cards) => {
        if (!controller.signal.aborted) setPage({ month, cards });
      })
      .catch((cause: Error) => {
        if (controller.signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [active, endpoint, month, onUnauthorized, revision]);

  const currentMonth = today.slice(0, 7);
  const openNew = () => onOpen(month === currentMonth ? today : month + "-01");
  return (
    <>
      <div className="diary-wall-toolbar">
        <div className="diary-month-nav">
          <button
            type="button"
            className="icon-button"
            aria-label="上个月"
            disabled={month === "0001-01"}
            onClick={() => onMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft size={16} />
          </button>
          <label className="diary-month-picker">
            <CalendarDays size={15} aria-hidden="true" />
            {month.slice(0, 4)} 年 {Number(month.slice(5))} 月
            <input
              type="month"
              aria-label="日记月份"
              value={month}
              min="0001-01"
              max={currentMonth}
              onChange={(event) => {
                const value = event.target.value;
                if (value && event.target.validity.valid) onMonth(value);
              }}
            />
          </label>
          <button
            type="button"
            className="icon-button"
            aria-label="下个月"
            disabled={month >= currentMonth}
            onClick={() => onMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={16} />
          </button>
        </div>
        <button type="button" className="button secondary" onClick={openNew}>
          <Plus size={15} /> 写日记
        </button>
      </div>
      {error ? (
        <p className="mascot-diary-status" role="alert">
          {error}{" "}
          <button
            type="button"
            className="ai-chat-link"
            onClick={() => setRevision(revision + 1)}
          >
            重新读取
          </button>
        </p>
      ) : !entries ? (
        <p className="mascot-diary-status" role="status">
          正在读取{personal ? "日记" : "便签"}…
        </p>
      ) : entries.length === 0 ? (
        <div className="diary-empty">
          <PenLine size={24} strokeWidth={1.4} aria-hidden="true" />
          <p>这个月还没有{personal ? "日记" : "便签"}</p>
          {!personal && (
            <span>完成计划或和玩偶聊天后，当天的活动会出现在这里。</span>
          )}
        </div>
      ) : (
        <ul
          className="diary-wall"
          aria-label={personal ? "日记列表" : "每日记忆便签"}
        >
          {entries.map(({ date, preview }) => {
            const day = date.slice(-2);
            return (
              <li key={date}>
                <button
                  type="button"
                  className="diary-slip"
                  data-paper={Number(day) % 4}
                  aria-label={`打开 ${date} 的日记`}
                  aria-describedby={`diary-preview-${date}`}
                  onClick={() => onOpen(date)}
                >
                  <span className="diary-slip-date">
                    <time dateTime={date}>{day}</time>
                    <span>
                      {date === today && "今天 · "}
                      {weekday.format(new Date(date + "T12:00:00Z"))}
                    </span>
                  </span>
                  <span
                    className="diary-slip-preview"
                    id={`diary-preview-${date}`}
                  >
                    {personal ? preview : preview.replace(/^- /gm, "• ")}
                  </span>
                  <ArrowUpRight
                    className="diary-slip-open"
                    size={15}
                    aria-hidden="true"
                  />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
