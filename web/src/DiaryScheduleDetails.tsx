import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import type {
  MascotDiaryEntry,
  MascotDiarySchedule,
} from "../../shared/contracts";
import { ApiError, request } from "./api";
import { diaryDescription } from "./scheduledChatView";
import { HistoryItem, ResultPreview } from "./ScheduledRunHistory";

const sources = { ai: "AI 便签", saved: "已保存" };

export default function DiaryScheduleDetails({
  schedule,
  onOpenDiary,
  onUnauthorized,
}: {
  schedule: MascotDiarySchedule;
  onOpenDiary: () => void;
  onUnauthorized: () => void;
}) {
  const [entries, setEntries] = useState<MascotDiaryEntry[]>();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    void request<MascotDiaryEntry[]>(
      "/api/scheduled-tasks/mascot-diary/entries",
      { signal },
    )
      .then((result) => {
        if (!signal.aborted) setEntries(result);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [schedule.date, schedule.state, revision, onUnauthorized]);

  if (error)
    return (
      <Alert variant="destructive">
        <AlertDescription>
          {error}
          <Button
            variant="link"
            size="sm"
            onClick={() => setRevision((n) => n + 1)}
          >
            重试
          </Button>
        </AlertDescription>
      </Alert>
    );
  if (!entries)
    return (
      <p className="ai-chat-wait" role="status">
        <Spinner /> 正在读取日记…
      </p>
    );

  const [latest, ...older] = entries;
  const cleared = schedule.state === "saved" && latest?.date !== schedule.date;
  const failed = schedule.state === "failed";
  const failure =
    "今天的日记生成失败，未写入内容。请检查模型设置后点「立即运行」重试。";
  const link = (
    <Button variant="ghost" size="sm" onClick={onOpenDiary}>
      查看日记墙 <ArrowUpRight data-icon="inline-end" />
    </Button>
  );
  if (!latest)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>{cleared ? "今天的日记已清空" : "还没有日记"}</EmptyTitle>
          <EmptyDescription>
            {cleared
              ? "今天不会再自动写入。"
              : failed
                ? failure
                : diaryDescription}
          </EmptyDescription>
        </EmptyHeader>
        {link}
      </Empty>
    );

  function preview(entry: MascotDiaryEntry) {
    return (
      <div className="schedule-result">
        <ResultPreview key={entry.date} link={link}>
          <p className="whitespace-pre-wrap">{entry.content}</p>
        </ResultPreview>
      </div>
    );
  }

  return (
    <>
      {failed && (
        <p role="alert" className="schedule-meta">
          {failure}
        </p>
      )}
      {cleared && <p className="schedule-meta">今天的日记已清空。</p>}
      <section>
        <h3 className="schedule-meta">
          {latest.source === "saved" ? "已保存的日记" : "最近生成的日记"}
          <time dateTime={latest.date}>{latest.date}</time>
        </h3>
        {preview(latest)}
      </section>
      <Separator />
      <section>
        <h3 className="schedule-meta">
          {older.some((entry) => entry.source === "saved")
            ? "历史日记"
            : "历史运行记录"}
        </h3>
        {!older.length && <p className="schedule-meta">暂无历史运行记录</p>}
        {older.map((entry) => (
          <HistoryItem
            key={entry.date}
            date={entry.date}
            label={entry.date}
            preview={entry.content.trimStart().split("\n", 1)[0]}
            status={sources[entry.source]}
          >
            {preview(entry)}
          </HistoryItem>
        ))}
      </section>
    </>
  );
}
