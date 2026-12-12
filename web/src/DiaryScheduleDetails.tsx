import { useId, useState } from "react";
import { BookOpen, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import type { MascotDiarySchedule } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";

const endpoint = "/api/scheduled-tasks/mascot-diary";
const statusText = {
  idle: "今天还没写",
  ai: "今天已用 AI 写过便签",
  fallback: "今天用了一句备用问候",
  saved: "今天已编辑，不再自动写",
};

export const diaryDescription =
  "聊过的日子，记下一件小事。没聊天时，也给你留一句问候。";

export default function DiaryScheduleDetails({
  schedule,
  mascotName,
  modelReady,
  onChange,
  onOpenDiary,
  onUnauthorized,
}: {
  schedule: MascotDiarySchedule;
  mascotName: string;
  modelReady: boolean;
  onChange: (schedule: MascotDiarySchedule) => void;
  onOpenDiary: () => void;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const [editedTime, setEditedTime] = useState<string>();
  const [pending, setPending] = useState<"save" | "run">();
  const [error, setError] = useState("");
  const time = editedTime ?? schedule.time;
  const busy = Boolean(pending);

  async function submit(action: "save" | "run", enabled = schedule.enabled) {
    if (busy) return;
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
      onChange(result);
      if (action === "save") setEditedTime(undefined);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
    } finally {
      setPending(undefined);
    }
  }

  return (
    <section className="schedule-diary">
      <p>{diaryDescription}</p>
      <FieldGroup className="schedule-fields">
        <Field orientation="horizontal">
          <FieldLabel htmlFor={id}>自动写{mascotName}日记</FieldLabel>
          <Switch
            id={id}
            checked={schedule.enabled}
            disabled={busy || (!time && !schedule.enabled)}
            onCheckedChange={(enabled) => void submit("save", enabled)}
          />
        </Field>
        <Field
          orientation="horizontal"
          data-disabled={busy}
          data-invalid={!time}
        >
          <FieldLabel htmlFor={id + "-time"}>每天</FieldLabel>
          <span>北京时间</span>
          <Input
            id={id + "-time"}
            aria-label="日记执行时间（北京时间）"
            type="time"
            value={time}
            required
            aria-invalid={!time}
            disabled={busy}
            onChange={(event) => setEditedTime(event.target.value)}
          />
          {time !== schedule.time && (
            <Button
              size="sm"
              disabled={!time || busy}
              onClick={() => void submit("save")}
            >
              保存时间
            </Button>
          )}
        </Field>
      </FieldGroup>
      {error && (
        <p className="ai-chat-catalog-error" role="alert">
          {error}
        </p>
      )}
      <div className="ai-chat-catalog-actions">
        <span className="ai-chat-catalog-message" role="status">
          {pending === "run"
            ? "正在写便签…"
            : pending === "save"
              ? "正在保存…"
              : statusText[schedule.state]}
        </span>
        {schedule.state === "idle" ? (
          <Button
            variant="outline"
            size="sm"
            disabled={busy}
            onClick={() => void submit("run")}
          >
            {pending === "run" ? (
              <Spinner data-icon="inline-start" />
            ) : (
              <PenLine data-icon="inline-start" />
            )}
            今天写一篇
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={onOpenDiary}>
            <BookOpen data-icon="inline-start" /> 查看日记
          </Button>
        )}
      </div>
      <p className="ai-chat-catalog-note">
        {modelReady
          ? `助手模型会参考你近 14 天发给${mascotName}的消息（最多 8 条），按当前性格写，尽量避开写过的内容。生成失败时会留下备用问候。`
          : "还没选择聊天模型，将使用备用短句。可在「助手配置」里选择模型。"}
        手动和定时合计每天最多写一次。你保存或清空的日记不会被覆盖。
      </p>
    </section>
  );
}
