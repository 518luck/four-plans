import { useEffect, useState } from "react";
import {
  HeartPulse,
  MoonStar,
  Pencil,
  Plus,
  Smile,
  Utensils,
} from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription } from "@/components/ui/empty";
import type { HealthRecord, HealthWeek } from "../../shared/health";
import { addDays, beijingDate } from "../../shared/planDates.mts";
import { ApiError, request } from "./api";
import DatePicker from "./DatePicker";
import HealthEditor, { type HealthEditorTarget } from "./HealthEditor";
import { healthLabels, recordSummary, weekOverview } from "./health";

const cards = [
  ["sleep", MoonStar, "记下入睡和醒来时间，看看睡了多久。"],
  ["mood", Smile, "此刻心情怎么样？记下影响你的事。"],
  ["meal", Utensils, "记下这顿吃了什么、喝了多少水。"],
] as const;

function weekday(date: string) {
  return "周" + "日一二三四五六"[new Date(date).getUTCDay()];
}

function HealthCards({
  date,
  items,
  onOpen,
}: {
  date: string;
  items: HealthRecord[];
  onOpen: (target: HealthEditorTarget) => void;
}) {
  return (
    <div className="health-cards">
      {cards.map(([kind, Icon, prompt]) => {
        const records = items.filter((item) => item.kind === kind);
        const sleep = kind === "sleep" ? records[0] : undefined;
        const label = healthLabels[kind];
        const ActionIcon = sleep ? Pencil : Plus;
        return (
          <section key={kind} aria-label={label}>
            <header>
              <span className="health-icon" data-kind={kind}>
                <Icon aria-hidden="true" />
              </span>
              <h2>{label}</h2>
              <Button
                size="sm"
                variant="outline"
                aria-label={(sleep ? "编辑" : "记录") + label}
                onClick={() => onOpen({ kind, date, item: sleep })}
              >
                <ActionIcon data-icon="inline-start" />
                {sleep ? "编辑" : "记录"}
              </Button>
            </header>
            {records.length === 0 && (
              <Empty className="items-start p-0 text-left">
                <EmptyDescription>{prompt}</EmptyDescription>
              </Empty>
            )}
            {records.map((item) => {
              const { title, detail, notes } = recordSummary(item);
              const extra = notes.filter(Boolean).join(" · ");
              return (
                <button
                  key={item.id}
                  type="button"
                  className="health-entry"
                  onClick={() => onOpen({ kind, date, item })}
                >
                  <strong>{title}</strong>
                  <span>{detail}</span>
                  {extra && <span>{extra}</span>}
                </button>
              );
            })}
          </section>
        );
      })}
    </div>
  );
}

export default function HealthPage({
  onUnauthorized,
  onNotify,
}: {
  onUnauthorized: () => void;
  onNotify: (message: string) => void;
}) {
  const [today, setToday] = useState(() => beijingDate());
  const [selection, setSelection] = useState<{ date: string; end: string }>();
  const [week, setWeek] = useState<HealthWeek>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  const [target, setTarget] = useState<HealthEditorTarget>();
  const end = selection?.end ?? today;
  const selected = selection?.date ?? today;

  useEffect(() => {
    const refresh = () => setToday(beijingDate());
    const timer = window.setTimeout(
      refresh,
      Date.parse(today + "T00:00:00+08:00") + 86400000 - Date.now(),
    );
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [today]);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    void request<HealthWeek>("/api/health-records?end=" + end, { signal })
      .then((data) => {
        if (!signal.aborted) setWeek(data);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [end, revision, onUnauthorized]);

  function choose(date: string) {
    if (date === today) return setSelection(undefined);
    const within = (last: string) => date <= last && date >= addDays(last, -6);
    setSelection({
      date,
      end: within(end) ? end : within(today) ? today : date,
    });
  }
  function reload() {
    setRevision((n) => n + 1);
  }
  const days = week?.end === end ? weekOverview(week) : [];
  const current = days.find((day) => day.date === selected);
  return (
    <section className="health-page" aria-label="健康">
      <h1>健康</h1>
      {error ? (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            <Button variant="ghost" size="sm" onClick={reload}>
              重新读取
            </Button>
          </AlertDescription>
        </Alert>
      ) : current ? (
        <>
          <section className="health-overview">
            <header>
              <HeartPulse aria-hidden="true" />
              <h2>{end === today ? "近 7 天" : "七天概览"}</h2>
              <span>
                {days[0].date.replaceAll("-", "/")} – {end.replaceAll("-", "/")}
              </span>
            </header>
            <div className="health-week">
              <div>
                <span>日期</span>
                <span>睡眠</span>
                <span>心情</span>
                <span>饮食</span>
              </div>
              {days.map(({ date, sleep, mood, meals }) => (
                <button
                  key={date}
                  type="button"
                  aria-pressed={date === selected}
                  onClick={() => choose(date)}
                  aria-label={`${date} ${weekday(date)}，睡眠${sleep?.label ?? "未记录"}，心情${mood ?? "未记录"}，饮食${meals ? meals + "次" : "未记录"}`}
                >
                  <strong>
                    {date === today ? (
                      "今天"
                    ) : (
                      <>
                        {Number(date.slice(-2))}
                        <span> {weekday(date)}</span>
                      </>
                    )}
                  </strong>
                  <span>{sleep?.compact ?? "—"}</span>
                  <span>{mood ?? "—"}</span>
                  <span>{meals ? meals + " 次" : "—"}</span>
                </button>
              ))}
            </div>
          </section>
          <div className="health-date">
            {selected === today && <strong>今天</strong>}
            <DatePicker
              button
              label="记录日期"
              value={selected}
              max={today}
              onChange={choose}
            />
            {selected !== today && (
              <Button variant="outline" size="sm" onClick={() => choose(today)}>
                回到今天
              </Button>
            )}
          </div>
          <HealthCards
            date={selected}
            items={current.items}
            onOpen={setTarget}
          />
        </>
      ) : (
        <div className="statistics-loading" role="status">
          正在读取健康记录…
        </div>
      )}
      {target && (
        <HealthEditor
          target={target}
          today={today}
          onClose={() => setTarget(undefined)}
          onSaved={(date, message) => {
            setTarget(undefined);
            choose(date);
            reload();
            onNotify(message);
          }}
          onUnauthorized={onUnauthorized}
          onConflict={reload}
        />
      )}
    </section>
  );
}
