import { Button } from "@/components/ui/button";
import { useEffect, useState } from "react";
import {
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  PenLine,
  Plus,
} from "lucide-react";
import type { DiaryCard } from "../../shared/contracts";
import { ApiError, request } from "./api";
import DatePicker from "./DatePicker";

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
  month: string;
  today: string;
  active: boolean;
  onMonth: (value: string) => void;
  onOpen: (date: string) => void;
  onUnauthorized: () => void;
};

export default function DiaryWall({
  month,
  today,
  active,
  onMonth,
  onOpen,
  onUnauthorized,
}: Props) {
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
    void request<DiaryCard[]>(`/api/assistant/diary?month=${month}`, {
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
  }, [active, month, onUnauthorized, revision]);

  const currentMonth = today.slice(0, 7);
  const openNew = () => onOpen(month === currentMonth ? today : month + "-01");
  return (
    <>
      <div className="diary-wall-toolbar">
        <div className="diary-month-nav">
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label="上个月"
            disabled={month === "0001-01"}
            onClick={() => onMonth(shiftMonth(month, -1))}
          >
            <ChevronLeft size={16} />
          </Button>
          <DatePicker
            type="month"
            label="日记月份"
            hideLabel
            value={month}
            max={currentMonth}
            onChange={onMonth}
          />
          <Button
            variant="ghost"
            size="icon-sm"
            type="button"
            aria-label="下个月"
            disabled={month >= currentMonth}
            onClick={() => onMonth(shiftMonth(month, 1))}
          >
            <ChevronRight size={16} />
          </Button>
        </div>
        <Button variant="outline" type="button" onClick={openNew}>
          <Plus size={15} /> 写日记
        </Button>
      </div>
      {error ? (
        <p className="mascot-diary-status" role="alert">
          {error}{" "}
          <Button
            variant="ghost"
            type="button"
            className="ai-chat-link"
            onClick={() => setRevision(revision + 1)}
          >
            重新读取
          </Button>
        </p>
      ) : !entries ? (
        <p className="mascot-diary-status" role="status">
          正在读取便签…
        </p>
      ) : entries.length === 0 ? (
        <div className="diary-empty">
          <PenLine size={24} strokeWidth={1.4} aria-hidden="true" />
          <p>这个月还没有便签</p>
          <span>
            完成计划或聊天后，这里会留下记录。也可以在「定时任务」里开启每日日记。
          </span>
        </div>
      ) : (
        <ul className="diary-wall" aria-label="每日记忆便签">
          {entries.map(({ date, preview }) => {
            const day = date.slice(-2);
            return (
              <li key={date}>
                <Button
                  variant="ghost"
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
                    {preview.replace(/^- /gm, "• ")}
                  </span>
                  <ArrowUpRight
                    className="diary-slip-open"
                    size={15}
                    aria-hidden="true"
                  />
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}
