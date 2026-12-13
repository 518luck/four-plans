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
import { Textarea } from "@/components/ui/textarea";
import {
  canInitiateChat,
  personalityLimits,
  type MascotPersonalityId,
  type PersonalityTuning,
} from "../../shared/mascotPersonalities.mts";
import { seconds, validInterval } from "./personalityEdits";

const { minPauseSeconds, maxPauseSeconds, lineLength, voiceLength } =
  personalityLimits;
const messages = {
  voice: "AI 回复口吻",
  welcome: "登录问候",
  focus: "重要计划",
  reminder: "到点提醒",
} as const;

export default function PersonalityFields({
  personality,
  draft,
  onChange,
}: {
  personality: MascotPersonalityId;
  draft: PersonalityTuning;
  onChange: (changes: Partial<PersonalityTuning>) => void;
}) {
  const prefix = useId();
  const social = canInitiateChat(personality);
  const invalidInterval = !validInterval(draft);
  const chance = Math.round(draft.smallTalkChance * 100);

  return (
    <FieldGroup className="gap-3">
      {!social && (
        <FieldDescription>
          沉默寡言不会主动搭话，仍会回复你并提醒到点的计划。
        </FieldDescription>
      )}
      {(["voice", "welcome", "focus", "reminder"] as const).map((key) => {
        if (!social && (key === "welcome" || key === "focus")) return null;
        const id = prefix + key;
        const invalid = !draft[key].trim();
        return (
          <Field
            key={key}
            className="gap-1.5"
            data-invalid={invalid || undefined}
          >
            <FieldLabel htmlFor={id}>{messages[key]}</FieldLabel>
            <Textarea
              id={id}
              rows={key === "voice" ? 2 : 1}
              className={key === "voice" ? undefined : "min-h-9"}
              required
              maxLength={key === "voice" ? voiceLength : lineLength}
              aria-invalid={invalid}
              value={draft[key]}
              onChange={({ target }) => onChange({ [key]: target.value })}
            />
            {invalid && <FieldError>请填写{messages[key]}</FieldError>}
            {key === "reminder" && (
              <FieldDescription>
                <code>{"{title}"}</code> 会替换为计划名称，
                <code>{"{time}"}</code> 会替换为提醒时间。
              </FieldDescription>
            )}
          </Field>
        );
      })}
      {social && (
        <>
          <Field className="gap-1.5">
            <FieldLabel htmlFor={prefix + "guide"}>搭话偏好（可选）</FieldLabel>
            <Textarea
              id={prefix + "guide"}
              rows={1}
              className="min-h-9"
              maxLength={voiceLength}
              placeholder="留空时，根据性格、时间和当前场景自由发挥。"
              value={draft.smallTalkGuide ?? ""}
              onChange={({ target }) =>
                onChange({
                  smallTalkGuide: target.value.trim()
                    ? target.value
                    : undefined,
                })
              }
            />
          </Field>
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
                    const pauseMinutes: [number, number] = [
                      ...draft.pauseMinutes,
                    ];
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
        </>
      )}
    </FieldGroup>
  );
}
