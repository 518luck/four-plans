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
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
  MascotDiarySchedule,
  MascotDiarySettings,
  ScheduledChat,
  ScheduledChatInput,
} from "../../shared/contracts";
import { diarySchedule } from "../../shared/chatSchedule.mts";
import { featureModel } from "../../shared/modelDefaults.mts";
import { beijingDate } from "../../shared/planDates.mts";
import { effortLabels, useChatModels } from "./aiChatModels";
import { ApiError, jsonBody, request } from "./api";
import { ChatModelMenuItems } from "./ChatModelSelect";
import LazyDatePicker from "./LazyDatePicker";
import Modal from "./Modal";
import {
  changeRepeat,
  dayNames,
  diaryDescription,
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
          <LazyDatePicker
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
        <LazyDatePicker
          type="time"
          id={id + "-time"}
          label="运行时间（北京时间）"
          value={schedule.time}
          onChange={(time) => onChange({ ...schedule, time })}
        />
      </Field>
    </FieldGroup>
  );
}

export default function ScheduledTaskEditor({
  task,
  mascotName,
  config,
  onClose,
  onSaved,
  onOpenProviders,
  onUnauthorized,
}: {
  task?: ScheduledChat | MascotDiarySchedule;
  mascotName: string;
  config: MascotSettingsState;
  onClose: () => void;
  onSaved: (task: ScheduledChat | MascotDiarySchedule) => void;
  onOpenProviders: () => void;
  onUnauthorized: () => void;
}) {
  const id = useId();
  const diary = task && "enabled" in task ? task : undefined;
  const chat = task && "id" in task ? task : undefined;
  const [name, setName] = useState(
    task?.name ?? (diary ? `${mascotName}日记` : ""),
  );
  const [prompt, setPrompt] = useState(
    task?.prompt ?? (diary ? diaryDescription : ""),
  );
  const [schedule, setSchedule] = useState<ChatSchedule>(() =>
    diary
      ? diarySchedule(diary)
      : (chat?.schedule ?? { repeat: "daily", time: "09:00" }),
  );
  const [notification, setNotification] = useState<
    ScheduledChatInput["notification"]
  >(task?.notification ?? (diary ? "off" : "important"));
  const [independent, setIndependent] = useState(
    chat?.newChat ?? diary?.todayOnly ?? false,
  );
  const [binding, setBinding] = useState(
    task?.providerId && task.model
      ? { providerId: task.providerId, model: task.model }
      : undefined,
  );
  const [effort, setEffort] = useState(task?.reasoningEffort);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const followDefault = !binding;
  const defaultModel = config.settings
    ? featureModel(config.settings, diary ? "diary" : "scheduled")
    : null;
  const models = useChatModels(
    config.available,
    null,
    binding ?? defaultModel,
    effort,
  );
  const modelError =
    config.providerLoadError || (!binding && config.settingsLoadError);
  const loading =
    !modelError && (!config.providers || (!binding && !config.settings));
  const valid = Boolean(
    prompt.trim() &&
    schedule.time &&
    (models.selected || (diary && followDefault)) &&
    (schedule.repeat !== "weekly" || schedule.weekdays.length),
  );

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!valid || saving) return;
    const fields = {
      name,
      prompt,
      notification,
      reasoningEffort: models.effortOverride,
    };
    setSaving(true);
    setError("");
    try {
      if (diary) {
        const { time, ...rule } = schedule;
        const input: MascotDiarySettings = {
          ...fields,
          ...binding,
          time,
          rule,
          enabled: diary.enabled,
          todayOnly: independent,
        };
        onSaved(
          await request<MascotDiarySchedule>(
            "/api/scheduled-tasks/mascot-diary",
            {
              method: "PUT",
              body: jsonBody(input),
            },
          ),
        );
      } else {
        const input: ScheduledChatInput = {
          ...fields,
          ...(binding ?? { providerId: "", model: "" }),
          schedule,
          newChat: independent,
        };
        onSaved(
          await request<ScheduledChat>(
            chat ? `/api/scheduled-tasks/${chat.id}` : "/api/scheduled-tasks",
            { method: chat ? "PUT" : "POST", body: jsonBody(input) },
          ),
        );
      }
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401) onUnauthorized();
      else setError((cause as Error).message);
      setSaving(false);
    }
  }

  return (
    <Modal
      title={task ? "编辑定时任务" : "设置定时任务"}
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
                placeholder={
                  diary
                    ? "说明… 例如，用两句话记下今天聊天里最开心的一件事。"
                    : "说明… 例如，查看今天的计划，列出最需要先做的三件事。"
                }
                onChange={({ target }) => setPrompt(target.value)}
              />
            </Field>
          </FieldGroup>
          <ScheduleFields schedule={schedule} onChange={setSchedule} />
          <Collapsible defaultOpen={!loading && !models.selected}>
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
                        ? diary
                          ? "首次写入、内容变化或使用备用问候时，在应用内提醒。"
                          : "首次出结果、回复变化或运行失败时，在应用内提醒。"
                        : "每次定时运行结束后，在应用内提醒。"}
                    </FieldDescription>
                  )}
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={id + "-new"}>
                    {diary ? "仅参考当天的对话" : "每次运行时都开启新聊天"}
                  </FieldLabel>
                  <Switch
                    id={id + "-new"}
                    checked={independent}
                    onCheckedChange={setIndependent}
                  />
                  <FieldDescription>
                    {diary ? (
                      <>
                        参考{independent ? "当天" : "近 14 天"}
                        发给助手的消息，最多 8 条。
                        每天最多写一次，已保存或清空的日记不会被覆盖。
                      </>
                    ) : independent ? (
                      "每次都从空白对话开始。"
                    ) : (
                      "沿用这个任务的聊天，包括你的追问。"
                    )}
                  </FieldDescription>
                </Field>
                <Field orientation="horizontal">
                  <FieldLabel htmlFor={id + "-model"}>模型</FieldLabel>
                  <DropdownMenu>
                    <DropdownMenuTrigger
                      id={id + "-model"}
                      disabled={
                        (!models.groups.length && followDefault) || saving
                      }
                      render={
                        <Button
                          variant="ghost"
                          type="button"
                          className="min-w-0 max-w-[75%]"
                        />
                      }
                    >
                      <span className="truncate">
                        {followDefault
                          ? "跟随默认模型"
                          : (models.selectedLabel ??
                            (loading ? "正在读取…" : "选择模型"))}
                      </span>
                      <ChevronDown data-icon="inline-end" />
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="end"
                      className="chat-model-list"
                      aria-label="选择模型"
                    >
                      <DropdownMenuRadioGroup
                        value={followDefault ? "default" : null}
                      >
                        <DropdownMenuRadioItem
                          value="default"
                          closeOnClick
                          onClick={() => {
                            setBinding(undefined);
                            setEffort(undefined);
                          }}
                        >
                          跟随默认模型
                        </DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <ChatModelMenuItems
                        models={
                          followDefault
                            ? { ...models, selected: undefined }
                            : models
                        }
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
                  {followDefault && models.selectedLabel && (
                    <FieldDescription>
                      当前使用 {models.providerName} · {models.selectedLabel}。
                      {models.reasoning && "单独设置思考强度会固定此模型。"}
                    </FieldDescription>
                  )}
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
                          diary && followDefault && models.reasoning
                            ? `自动（${effortLabels[models.reasoning.levels[0]]}）`
                            : models.selected && !models.reasoning
                              ? "此模型不支持调整"
                              : "模型默认",
                      },
                      ...(models.reasoning?.levels.map((value) => ({
                        value,
                        label: effortLabels[value],
                      })) ?? []),
                    ]}
                    onValueChange={(value) => {
                      if (followDefault && value) setBinding(models.selected);
                      setEffort(value || undefined);
                    }}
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
                {models.groups.length > 0 && "可在「高级」中选择可用的模型。"}
                {followDefault && diary && "未配置时将使用备用问候。"}
                请前往「个人设置 → 模型供应商 → 默认模型」配置。
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  onClick={onOpenProviders}
                >
                  去配置默认模型
                </Button>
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
