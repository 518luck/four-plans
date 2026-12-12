import { useEffect, useId, useState } from "react";
import { BookOpen, Info, NotebookPen, PenLine } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import type { MascotDiarySchedule } from "../../shared/contracts";
import { addDays } from "../../shared/planDates.mts";
import { ApiError, jsonBody, request } from "./api";
import { ChatCatalogCard, ChatCatalogNoResults } from "./ChatCatalogCard";
import { matchesCatalog } from "./chatCatalog";

const endpoint = "/api/scheduled-tasks/mascot-diary";
const description = "聊过的日子，记下一件小事。没聊天时，也给你留一句问候。";
const statusText = {
  idle: "今天还没写",
  ai: "今天已用 AI 写过便签",
  fallback: "今天用了一句备用问候",
  saved: "今天已编辑，不再自动写",
};

export default function ScheduledTasksPanel({
  visible,
  search,
  mascotName,
  modelReady,
  onOpenDiary,
  onUnauthorized,
}: {
  visible: boolean;
  search: string;
  mascotName: string;
  modelReady: boolean;
  onOpenDiary: () => void;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const title = `${mascotName}日记`;
  const [schedule, setSchedule] = useState<MascotDiarySchedule>();
  const [editedTime, setEditedTime] = useState<string>();
  const [pending, setPending] = useState<"save" | "run">();
  const [error, setError] = useState("");
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!visible) return;
    const controller = new AbortController();
    const { signal } = controller;
    setError("");
    setSchedule(undefined);
    void request<MascotDiarySchedule>(endpoint, { signal })
      .then((result) => {
        if (!signal.aborted) setSchedule(result);
      })
      .catch((cause: Error) => {
        if (signal.aborted) return;
        if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
        else setError(cause.message);
      });
    return () => controller.abort();
  }, [visible, revision, onUnauthorized]);

  const time = editedTime ?? schedule?.time ?? "";
  const busy = Boolean(pending);

  useEffect(() => {
    if (!visible || !schedule || busy || time !== schedule.time) return;
    // Only refresh the status. The Worker runs the task, even with this page closed.
    const nextCheck =
      schedule.enabled && schedule.state === "idle"
        ? Date.parse(`${schedule.date}T${time}:00+08:00`) + 60_000
        : Date.parse(`${addDays(schedule.date, 1)}T00:00:00+08:00`);
    const timer = window.setTimeout(
      () => setRevision((value) => value + 1),
      Math.max(60_000, nextCheck - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [visible, schedule, busy, time]);

  async function submit(action: "save" | "run", enabled = schedule?.enabled) {
    if (!schedule || busy) return;
    setPending(action);
    setError("");
    try {
      const result =
        action === "save"
          ? await request<MascotDiarySchedule>(endpoint, {
              method: "PUT",
              body: jsonBody({ enabled, time: time || schedule.time }),
            })
          : await request<MascotDiarySchedule>(endpoint + "/run", {
              method: "POST",
              body: jsonBody({}),
              timeoutMs: 25_000,
            });
      setSchedule(result);
      if (action === "save") setEditedTime(undefined);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setPending(undefined);
    }
  }

  return (
    <section aria-labelledby={id}>
      <header className="ai-chat-catalog-heading">
        <h1 id={id}>定时任务</h1>
        <p>按北京时间每天执行，关掉页面也能运行。</p>
        {pending === "save" && (
          <span role="status" className="ai-chat-catalog-message">
            正在保存…
          </span>
        )}
      </header>
      {error && (
        <Alert variant="destructive">
          <AlertDescription>
            {error}
            {!schedule && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setRevision((value) => value + 1)}
              >
                重新读取
              </Button>
            )}
          </AlertDescription>
        </Alert>
      )}
      {!schedule && !error && (
        <p className="ai-chat-catalog-message" role="status">
          正在读取定时任务…
        </p>
      )}
      {schedule &&
        (matchesCatalog(search, title, description) ? (
          <>
            <ul className="ai-chat-catalog" aria-label="定时任务列表">
              <ChatCatalogCard
                icon={<NotebookPen size={19} aria-hidden="true" />}
                title={<h2>{title}</h2>}
                toggle={
                  <Switch
                    checked={schedule.enabled}
                    aria-label={`自动写${title}`}
                    aria-describedby={id + "-description"}
                    disabled={busy || (!time && !schedule.enabled)}
                    onCheckedChange={(enabled) => void submit("save", enabled)}
                  />
                }
                footer={
                  <div className="diary-schedule-controls">
                    <form
                      onSubmit={(event) => {
                        event.preventDefault();
                        void submit("save");
                      }}
                    >
                      <FieldGroup>
                        <Field
                          orientation="horizontal"
                          data-disabled={busy}
                          data-invalid={!time}
                        >
                          <FieldLabel htmlFor={id + "-time"}>每天</FieldLabel>
                          <Input
                            id={id + "-time"}
                            aria-label="日记执行时间（北京时间）"
                            type="time"
                            value={time}
                            required
                            aria-invalid={!time}
                            disabled={busy}
                            onChange={(event) =>
                              setEditedTime(event.target.value)
                            }
                          />
                          {time !== schedule.time && (
                            <Button
                              type="submit"
                              size="sm"
                              disabled={!time || busy}
                            >
                              保存时间
                            </Button>
                          )}
                        </Field>
                      </FieldGroup>
                    </form>
                    <div className="ai-chat-catalog-actions">
                      <span className="ai-chat-catalog-message" role="status">
                        {pending === "run"
                          ? "正在写便签…"
                          : statusText[schedule.state]}
                      </span>
                      {schedule.state === "idle" ? (
                        <Button
                          variant="outline"
                          type="button"
                          size="sm"
                          disabled={busy}
                          onClick={() => void submit("run")}
                        >
                          {pending === "run" ? (
                            <Spinner
                              data-icon="inline-start"
                              aria-label="正在写日记"
                            />
                          ) : (
                            <PenLine data-icon="inline-start" />
                          )}
                          今天写一篇
                        </Button>
                      ) : (
                        <Button
                          variant="outline"
                          type="button"
                          size="sm"
                          onClick={onOpenDiary}
                        >
                          <BookOpen data-icon="inline-start" /> 查看日记
                        </Button>
                      )}
                    </div>
                  </div>
                }
              >
                <p id={id + "-description"}>{description}</p>
              </ChatCatalogCard>
            </ul>
            <p className="ai-chat-catalog-note">
              <Info size={15} aria-hidden="true" />
              <span>
                {modelReady
                  ? `助手模型会参考你近 14 天发给${mascotName}的消息（最多 8 条），按当前性格写，尽量避开写过的内容。生成失败时会留下备用问候。`
                  : "还没选择聊天模型，将使用备用短句。可在「助手配置」里选择模型。"}
                手动和定时合计每天最多写一次。你保存或清空的日记不会被覆盖。
              </span>
            </p>
          </>
        ) : (
          <ChatCatalogNoResults />
        ))}
    </section>
  );
}
