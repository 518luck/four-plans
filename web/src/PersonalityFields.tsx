import { useId } from "react";
import {
  Field,
  FieldDescription,
  FieldError,
  FieldGroup,
  FieldLabel,
  FieldTitle,
} from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { Switch } from "@/components/ui/switch";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  isPersonalityIcon,
  personalityLimits,
  type PersonalityTuning,
} from "../../shared/mascotPersonalities.mts";
import { iconChoices } from "./personalityChoices";
import {
  seconds,
  validCount,
  validInterval,
  validSections,
} from "./personalityEdits";

const {
  minPauseSeconds,
  maxPauseSeconds,
  lineLength,
  voiceLength,
  labelLength,
  maxSmallTalkLength,
  maxRecentCount,
} = personalityLimits;
const sections = [
  ["basic", "基本设置"],
  ["social", "主动搭话"],
  ["rules", "生成规则"],
] as const;
const scenes = [
  ["timed", "定时搭话"],
  ["operation", "操作后搭话"],
  ["finished", "任务完成后搭话"],
] as const;

function TextSetting({
  label,
  value,
  onChange,
  maxLength = voiceLength,
  placeholder,
  required = true,
  rows = 1,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength?: number;
  placeholder?: string;
  required?: boolean;
  rows?: number;
}) {
  const id = useId();
  const invalid = required && !value.trim();
  return (
    <Field className="min-w-0 gap-1.5" data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Textarea
        id={id}
        rows={rows}
        className={rows === 1 ? "min-h-9" : undefined}
        placeholder={placeholder}
        required={required}
        maxLength={maxLength}
        aria-invalid={invalid}
        value={value}
        onChange={({ target }) => onChange(target.value)}
      />
      {invalid && <FieldError>请填写{label}</FieldError>}
    </Field>
  );
}

function RuleCount({
  label,
  value,
  onChange,
  min,
  max,
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min: number;
  max: number;
}) {
  const id = useId();
  const invalid = !validCount(value, min, max);
  return (
    <Field className="min-w-0 gap-1.5" data-invalid={invalid || undefined}>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <Input
        id={id}
        type="number"
        min={min}
        max={max}
        step={1}
        required
        aria-invalid={invalid}
        value={Number.isFinite(value) ? value : ""}
        onChange={({ target }) => onChange(target.valueAsNumber)}
      />
      {invalid && (
        <FieldError>
          请输入 {min}–{max} 的整数
        </FieldError>
      )}
    </Field>
  );
}

type EditorProps = {
  draft: PersonalityTuning;
  onChange: (changes: Partial<PersonalityTuning>) => void;
};

function BasicFields({ draft, onChange }: EditorProps) {
  const prefix = useId();
  const invalidName = !draft.label.trim();
  return (
    <FieldGroup className="gap-3">
      <Field className="gap-1.5" data-invalid={invalidName || undefined}>
        <FieldLabel htmlFor={prefix + "label"}>性格名称</FieldLabel>
        <Input
          id={prefix + "label"}
          required
          maxLength={labelLength}
          aria-invalid={invalidName}
          value={draft.label}
          onChange={({ target }) => onChange({ label: target.value })}
        />
        {invalidName && <FieldError>请填写性格名称</FieldError>}
      </Field>
      <Field className="gap-1.5">
        <FieldTitle id={prefix + "icons"}>性格图标</FieldTitle>
        <ToggleGroup
          aria-labelledby={prefix + "icons"}
          value={[draft.icon]}
          variant="outline"
          className="grid w-full grid-cols-4 gap-1.5 @sm/field-group:grid-cols-8"
          onValueChange={([icon]) => {
            if (isPersonalityIcon(icon)) onChange({ icon });
          }}
        >
          {iconChoices.map(({ value, label, Icon }) => (
            <ToggleGroupItem
              key={value}
              value={value}
              type="button"
              aria-label={label}
              title={label}
              className="aria-pressed:bg-primary aria-pressed:text-primary-foreground"
            >
              <Icon className="size-4" aria-hidden="true" />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </Field>
      <TextSetting
        label="AI 回复口吻"
        value={draft.voice}
        rows={2}
        onChange={(voice) => onChange({ voice })}
      />
      <TextSetting
        label="到点提醒"
        value={draft.reminder}
        maxLength={lineLength}
        onChange={(reminder) => onChange({ reminder })}
      />
      <FieldDescription>
        <code>{"{title}"}</code> 会替换为计划名称，<code>{"{time}"}</code>{" "}
        会替换为提醒时间。
      </FieldDescription>
    </FieldGroup>
  );
}

export function ProactiveFields({ draft, onChange }: EditorProps) {
  const prefix = useId();
  const invalidInterval = !validInterval(draft);
  const chance = Math.round(draft.smallTalkChance * 100);
  return (
    <FieldGroup className="gap-3">
      <TextSetting
        label="登录问候"
        value={draft.welcome}
        maxLength={lineLength}
        onChange={(welcome) => onChange({ welcome })}
      />
      <TextSetting
        label="重要计划"
        value={draft.focus}
        maxLength={lineLength}
        onChange={(focus) => onChange({ focus })}
      />
      <TextSetting
        label="搭话偏好（可选）"
        required={false}
        value={draft.smallTalkGuide ?? ""}
        placeholder="留空时，根据性格、时间和当前场景自由发挥。"
        onChange={(smallTalkGuide) =>
          onChange({
            smallTalkGuide: smallTalkGuide.trim() ? smallTalkGuide : undefined,
          })
        }
      />
      <FieldGroup className="grid grid-cols-2 gap-3 @lg/field-group:grid-cols-4">
        {["最短间隔（秒）", "最长间隔（秒）"].map((label, index) => (
          <Field
            key={label}
            className="gap-1.5 min-w-0"
            data-invalid={invalidInterval || undefined}
          >
            <FieldLabel htmlFor={prefix + index}>{label}</FieldLabel>
            <Input
              id={prefix + index}
              type="number"
              min={minPauseSeconds}
              max={maxPauseSeconds}
              step={1}
              required
              aria-invalid={invalidInterval}
              value={seconds(draft.pauseMinutes[index]) || ""}
              onChange={({ target }) => {
                const pauseMinutes: [number, number] = [...draft.pauseMinutes];
                pauseMinutes[index] = Math.round(target.valueAsNumber) / 60;
                onChange({ pauseMinutes });
              }}
            />
          </Field>
        ))}
        <Field className="col-span-2 gap-1.5">
          <FieldTitle className="justify-between">
            操作触发概率 <output>{chance}%</output>
          </FieldTitle>
          <Slider
            className="flex h-9 items-center"
            aria-label="操作触发概率"
            aria-valuetext={`${chance}%`}
            value={chance}
            onValueChange={(value) => {
              if (typeof value === "number")
                onChange({ smallTalkChance: value / 100 });
            }}
          />
        </Field>
        {invalidInterval ? (
          <FieldError className="col-span-full">
            间隔需在 {minPauseSeconds}–{maxPauseSeconds}{" "}
            秒之间，且最短间隔不能超过最长间隔。
          </FieldError>
        ) : (
          <FieldDescription className="col-span-full">
            定时搭话会在设定的间隔内随机触发。达到最短间隔后，操作计划也可能触发搭话。
          </FieldDescription>
        )}
      </FieldGroup>
    </FieldGroup>
  );
}

export function GenerationFields({ draft, onChange }: EditorProps) {
  return (
    <FieldGroup className="gap-3">
      {scenes.map(([key, label]) => (
        <TextSetting
          key={key}
          label={label + "提示词"}
          value={draft.scenePrompts[key]}
          onChange={(text) =>
            onChange({
              scenePrompts: { ...draft.scenePrompts, [key]: text },
            })
          }
        />
      ))}
      <div className="grid gap-2 @md/field-group:grid-cols-[1fr_7rem]">
        <TextSetting
          label="回复长度要求"
          value={draft.lengthGuide}
          onChange={(lengthGuide) => onChange({ lengthGuide })}
        />
        <RuleCount
          label="字数上限"
          min={1}
          max={maxSmallTalkLength}
          value={draft.maxChars}
          onChange={(maxChars) => onChange({ maxChars })}
        />
      </div>
      <div className="grid gap-2 @md/field-group:grid-cols-[1fr_7rem]">
        <TextSetting
          label="避免重复规则"
          value={draft.repeatGuide}
          onChange={(repeatGuide) => onChange({ repeatGuide })}
        />
        <RuleCount
          label="避重条数"
          min={0}
          max={maxRecentCount}
          value={draft.recentCount}
          onChange={(recentCount) => onChange({ recentCount })}
        />
      </div>
      <FieldDescription>
        超长或与近期搭话完全相同的内容不会显示。避重条数填 0 可关闭避重。
      </FieldDescription>
    </FieldGroup>
  );
}

export default function PersonalityFields({ draft, onChange }: EditorProps) {
  const prefix = useId();
  const valid = validSections(draft);
  return (
    <Tabs defaultValue="basic" className="gap-4">
      <TabsList className="w-full" aria-label="性格设置">
        {sections.map(([key, title]) => (
          <TabsTrigger key={key} value={key} className="px-1">
            {title}
            {!valid[key] && (
              <span className="size-1.5 rounded-full bg-destructive">
                <span className="sr-only">有未填或无效的设置</span>
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      <Field orientation="horizontal" className="justify-between">
        <div className="flex flex-col gap-1">
          <FieldLabel htmlFor={prefix + "proactive"}>允许主动搭话</FieldLabel>
          <FieldDescription>
            {draft.proactive
              ? "在总览主动问候、聊重要计划或发起闲聊。"
              : "已关闭问候、重要计划和闲聊。仍会回复消息和提醒到点的计划。"}
          </FieldDescription>
        </div>
        <Switch
          id={prefix + "proactive"}
          checked={draft.proactive}
          onCheckedChange={(proactive) => onChange({ proactive })}
        />
      </Field>

      <TabsContent value="basic">
        <BasicFields draft={draft} onChange={onChange} />
      </TabsContent>
      <TabsContent value="social">
        <ProactiveFields draft={draft} onChange={onChange} />
      </TabsContent>
      <TabsContent value="rules">
        <GenerationFields draft={draft} onChange={onChange} />
      </TabsContent>
    </Tabs>
  );
}
