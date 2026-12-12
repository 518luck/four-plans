import { useId, useState, type FormEvent } from "react";
import { ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type {
  ChatSchedule,
  ScheduledChat,
  ScheduledChatInput,
} from "../../shared/contracts";
import { beijingDate } from "../../shared/planDates.mts";
import { effortLabels, getChatModels } from "./aiChatModels";
import { ApiError, jsonBody, request } from "./api";
import { ChatModelMenuItems } from "./ChatModelSelect";
import DatePicker from "./DatePicker";
import Modal from "./Modal";
import {
  changeRepeat,
  dayNames,
  notifications,
  repeats,
} from "./scheduledChatView";
import SelectField from "./SelectField";
import type { MascotSettingsState } from "./useMascotSettings";

function ScheduleFields({
  schedule,
  onChange,
}: {
  schedule: ChatSchedule;
  onChange: (schedule: ChatSchedule) => void;
}) {
  const id = useId();
  return (
    <FieldGroup className="schedule-fields">
      <Field orientation="horizontal">
        <FieldLabel htmlFor={id}>重复</FieldLabel>
        <SelectField
          id={id}
          items={repeats}
          value={schedule.repeat}
          onValueChange={(repeat) =>
            onChange(changeRepeat(repeat, schedule.time))
          }
        />
      </Field>
      {schedule.repeat === "once" && (
        <Field orientation="horizontal">
          <FieldLabel>日期</FieldLabel>
          <DatePicker
            value={schedule.date}
            min={beijingDate()}
            label="运行日期"
            hideLabel
            onChange={(date) => onChange({ ...schedule, date })}
          />
        </Field>
      )}
      {schedule.repeat === "weekly" && (
        <Field
          orientation="responsive"
          data-invalid={!schedule.weekdays.length}
        >
          <FieldLabel id={id + "-days"}>运行日</FieldLabel>
          <ToggleGroup
            multiple
            aria-labelledby={id + "-days"}
            size="sm"
            spacing={1}
            value={schedule.weekdays.map(String)}
            onValueChange={(days) =>
              onChange({ ...schedule, weekdays: days.map(Number).sort() })
            }
          >
            {dayNames.map((label, i) => (
              <ToggleGroupItem
                key={label}
                value={String(i + 1)}
                aria-label={`周${label}`}
              >
                {label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          {!schedule.weekdays.length && <FieldError>请至少选择一天</FieldError>}
        </Field>
      )}
      {schedule.repeat === "monthly" && (
        <Field orientation="horizontal">
          <FieldLabel htmlFor={id + "-day"}>日期</FieldLabel>
          <SelectField
            id={id + "-day"}
            value={schedule.day}
            items={Array.from({ length: 31 }, (_, i) => ({
              value: i + 1,
              label: `${i + 1} 日`,
            }))}
            onValueChange={(day) => onChange({ ...schedule, day })}
          />
          {schedule.day > 28 && (
            <FieldDescription>当月没有这一天时，在月末运行。</FieldDescription>
          )}
        </Field>
      )}
      <Field orientation="horizontal">
        <FieldLabel htmlFor={id + "-time"}>时间</FieldLabel>
        <span>北京时间</span>
        <Input
          id={id + "-time"}
          type="time"
          required
          value={schedule.time}
          onChange={({ target }) =>
            onChange({ ...schedule, time: target.value })
          }
        />
      </Field>
    </FieldGroup>
  );
}

export default function ScheduledChatEditor({
  task,
  config,
  onClose,
  onSaved,
  onOpenProviders,
  onUnauthorized,
}: {
  task?: ScheduledChat;
  config: MascotSettingsState;
  onClose: () => void;
  onSaved: (task: ScheduledChat) => void;
  onOpenProviders: () => void;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const [name, setName] = useState(task?.name ?? "");
  const [prompt, setPrompt] = useState(task?.prompt ?? "");
  const [schedule, setSchedule] = useState<ChatSchedule>(
    task?.schedule ?? { repeat: "daily", time: "09:00" },
  );
  const [notification, setNotification] = useState<
    ScheduledChatInput["notification"]
  >(task?.notification ?? "important");
  const [newChat, setNewChat] = useState(task?.newChat ?? false);
  const [binding, setBinding] = useState(
    task && { providerId: task.providerId, model: task.model },
  );
  const [effort, setEffort] = useState(task?.reasoningEffort);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const models = getChatModels(
    config.available,
    config.settings,
    binding ?? null,
    effort,
  );
  const modelError =
    config.providerLoadError || (!binding && config.settingsLoadError);
  const loading =
    !modelError && (!config.providers || (!binding && !config.settings));
  const valid = Boolean(
    prompt.trim() &&
    schedule.time &&
    models.selected &&
    (schedule.repeat !== "weekly" || schedule.weekdays.length),
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || !models.selected || saving) return;
    const input: ScheduledChatInput = {
      name,
      prompt,
      schedule,
      notification,
      newChat,
      ...models.selected,
      reasoningEffort: models.effortOverride,
    };
    setSaving(true);
    setError("");
    try {
      const saved = await request<ScheduledChat>(
        task ? `/api/scheduled-tasks/${task.id}` : "/api/scheduled-tasks",
        {
          method: task ? "PUT" : "POST",
          body: jsonBody(input),
        },
      );
      onSaved(saved);
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={task ? "编辑定时任务" : "设置定时任务"}
      wide
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form className="schedule-editor" onSubmit={submit}>
        <fieldset disabled={saving}>
          <FieldGroup className="schedule-instructions">
            <Field>
              <FieldLabel className="sr-only" htmlFor={id + "-name"}>
                任务名称
              </FieldLabel>
              <Input
                id={id + "-name"}
                value={name}
                maxLength={80}
                placeholder="任务名称（选填）"
                onChange={({ target }) => setName(target.value)}
              />
            </Field>
            <Field>
              <FieldLabel className="sr-only" htmlFor={id + "-prompt"}>
                任务说明
              </FieldLabel>
              <Textarea
                id={id + "-prompt"}
                data-autofocus
                required
                rows={4}
                value={prompt}
                placeholder="说明… 例如，查看今天的计划，列出最需要先做的三件事。"
                onChange={({ target }) => setPrompt(target.value)}
              />
            </Field>
          </FieldGroup>
          <ScheduleFields schedule={schedule} onChange={setSchedule} />
          <Collapsible
            defaultOpen={Boolean(task) || (!loading && !models.selected)}
          >
            <CollapsibleTrigger
              render={<Button type="button" size="sm" variant="ghost" />}
            >
              高级 <ChevronDown data-icon="inline-end" />
            </CollapsibleTrigger>
            <CollapsibleContent>
              <FieldGroup className="schedule-fields">
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={id + "-notice"}>通知</FieldLabel>
                  <SelectField
                    id={id + "-notice"}
                    value={notification}
                    items={notifications}
                    onValueChange={setNotification}
                  />
                  {notification !== "off" && (
                    <FieldDescription>
                      {notification === "important"
                        ? "首次出结果、回复变化或运行失败时，在应用内提醒。"
                        : "每次定时运行结束后，在应用内提醒。"}
                    </FieldDescription>
                  )}
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={id + "-new"}>
                    每次运行时都开启新聊天
                  </FieldLabel>
                  <Switch
                    id={id + "-new"}
                    checked={newChat}
                    onCheckedChange={setNewChat}
                  />
                  <FieldDescription>
                    {newChat
                      ? "每次都从空白对话开始。"
                      : "沿用这个任务的聊天，包括你的追问。"}
                  </FieldDescription>
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={id + "-model"}>模型</FieldLabel>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      id={id + "-model"}
                      disabled={!models.groups.length || saving}
                      render={
                        <Button
                          variant="ghost"
                          type="button"
                          className="min-w-0 max-w-[75%]"
                        />
                      }
                    >
                      <span className="truncate">
                        {models.selectedLabel ??
                          (loading ? "正在读取…" : "选择模型")}
                      </span>
                      <ChevronDown data-icon="inline-end" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="chat-model-list"
                      aria-label="选择模型"
                    >
                      <ChatModelMenuItems
                        models={models}
                        onChange={(value) => {
                          setBinding(value);
                          if (
                            value.model !== models.selected?.model ||
                            value.providerId !== models.selected.providerId
                          )
                            setEffort(undefined);
                        }}
                      />
                    </DropdownMenuContent>
                  </DropdownMenu>
                </Field>
                <Field
                  orientation="horizontal"
                  data-disabled={!models.reasoning}
                >
                  <FieldLabel htmlFor={id + "-effort"}>思考强度</FieldLabel>
                  <SelectField
                    id={id + "-effort"}
                    disabled={!models.reasoning}
                    value={models.effortOverride ?? ""}
                    items={[
                      {
                        value: "" as const,
                        label:
                          models.selected && !models.reasoning
                            ? "此模型不支持调整"
                            : "模型默认",
                      },
                      ...(models.reasoning?.levels.map((value) => ({
                        value,
                        label: effortLabels[value],
                      })) ?? []),
                    ]}
                    onValueChange={(value) => setEffort(value || undefined)}
                  />
                </Field>
              </FieldGroup>
            </CollapsibleContent>
          </Collapsible>
          {modelError ? (
            <FieldError>
              {modelError}{" "}
              <Button
                type="button"
                size="sm"
                variant="link"
                onClick={config.reload}
              >
                重试
              </Button>
            </FieldError>
          ) : (
            !loading &&
            !models.selected && (
              <FieldError>
                {models.groups.length ? (
                  "请在「高级」中重新选择可用的模型。"
                ) : (
                  <>
                    请先配置聊天模型。
                    <Button
                      type="button"
                      variant="link"
                      size="sm"
                      onClick={onOpenProviders}
                    >
                      去配置模型供应商
                    </Button>
                  </>
                )}
              </FieldError>
            )
          )}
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
          <Button type="submit" disabled={!valid || saving}>
            {saving && <Spinner data-icon="inline-start" />}
            {task ? "保存" : "创建"}
          </Button>
        </footer>
      </form>
    </Modal>
  );
}
