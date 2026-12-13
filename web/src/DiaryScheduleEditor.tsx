import { useId, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Spinner } from "@/components/ui/spinner";
import type { MascotDiarySchedule } from "../../shared/contracts";
import { ApiError, jsonBody, request } from "./api";
import Modal from "./Modal";
import TimePicker from "./TimePicker";

export function saveDiarySchedule(enabled: boolean, time: string) {
  return request<MascotDiarySchedule>("/api/scheduled-tasks/mascot-diary", {
    method: "PUT",
    body: jsonBody({ enabled, time }),
  });
}

export default function DiaryScheduleEditor({
  schedule,
  mascotName,
  modelReady,
  onSaved,
  onClose,
  onUnauthorized,
}: {
  schedule: MascotDiarySchedule;
  mascotName: string;
  modelReady: boolean;
  onSaved: (schedule: MascotDiarySchedule) => void;
  onClose: () => void;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const [time, setTime] = useState(schedule.time);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      onSaved(await saveDiarySchedule(schedule.enabled, time));
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={`编辑${mascotName}日记任务`}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form className="schedule-editor" onSubmit={submit}>
        <fieldset disabled={saving}>
          <FieldGroup className="schedule-fields">
            <Field orientation="horizontal" data-disabled={saving}>
              <FieldLabel htmlFor={id}>每天</FieldLabel>
              <span>北京时间</span>
              <TimePicker
                id={id}
                label="日记执行时间（北京时间）"
                value={time}
                disabled={saving}
                onChange={setTime}
              />
              {!schedule.enabled && (
                <FieldDescription>
                  任务已暂停。保存时间后，可在「更多任务操作」中恢复。
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>
          <FieldDescription>
            {modelReady
              ? `${mascotName}会参考近 14 天你发来的消息（最多 8 条），按当前性格写日记。生成失败时会留下备用问候。`
              : "还没选择聊天模型，将使用备用问候。可在「助手配置」里选择模型。"}
            每天最多写一次。你保存或清空的日记不会被覆盖。
          </FieldDescription>
          {error && <FieldError>{error}</FieldError>}
        </fieldset>
        <footer>
          <Button
            type="button"
            variant="secondary"
            onClick={onClose}
            disabled={saving}
          >
            取消
          </Button>
          <Button type="submit" disabled={saving || time === schedule.time}>
            {saving && <Spinner data-icon="inline-start" />}
            保存
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
