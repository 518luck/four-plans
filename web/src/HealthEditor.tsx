import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import {
  Field,
  FieldLabel,
  FieldGroup,
  FieldDescription,
  FieldTitle,
} from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { Input } from "@/components/ui/input";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  dreams,
  energyLevels,
  foodTags,
  fullnessLevels,
  HEALTH_TEXT_LIMIT,
  influences,
  meals,
  moods,
  sleepQualities,
  stresses,
  type HealthDetails,
  type HealthRecord,
} from "../../shared/health";
import {
  dimensionFields,
  validateDimension,
  type DimensionDetails,
  type HealthField,
} from "../../shared/healthDimensions";
import { beijingTime } from "../../shared/chatSchedule.mts";
import { ApiError, jsonBody, request } from "./api";
import { useCreateRecord } from "./useCreateRecord";
import ConfirmDialog from "./ConfirmDialog";
import DatePicker from "./DatePicker";
import Modal from "./Modal";
import { healthLabels, sleepDuration } from "./health";

function Choices({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: string[];
  value: string | string[];
  onChange: (values: string[]) => void;
}) {
  const multiple = Array.isArray(value);
  return (
    <Field>
      <FieldTitle>{label}</FieldTitle>
      <ToggleGroup
        aria-label={label}
        multiple={multiple}
        value={multiple ? value : value ? [value] : []}
        onValueChange={onChange}
        variant="outline"
        size="sm"
        className="flex-wrap"
      >
        {options.map((option) => (
          <ToggleGroupItem key={option} value={option}>
            {option}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </Field>
  );
}

function DimensionFields({
  data,
  onChange,
}: {
  data: DimensionDetails;
  onChange: (next: DimensionDetails) => void;
}) {
  const fields: HealthField[] = dimensionFields[data.kind];
  return (
    <>
      {fields.map(({ key, label, options, unit, decimal, hint, required }) => {
        const value = data.values[key] ?? "";
        const update = (next: string | number) =>
          onChange({ ...data, values: { ...data.values, [key]: next } });
        if (options)
          return (
            <Choices
              key={key}
              label={label + (required ? "" : "（选填）")}
              options={options}
              value={String(value)}
              onChange={([next = ""]) => update(next)}
            />
          );
        const id = "health-" + key;
        const caption = label + (unit ? "（" + unit + "）" : "");
        return (
          <Field key={key}>
            <FieldLabel htmlFor={id}>
              {caption}
              {!required && "（选填）"}
            </FieldLabel>
            {unit ? (
              <Input
                id={id}
                type="number"
                min={decimal ? 0 : 1}
                max={key === "minutes" ? 1440 : undefined}
                step={decimal ? "any" : 1}
                inputMode={decimal ? "decimal" : "numeric"}
                required={required}
                value={value}
                onChange={(e) =>
                  update(e.target.value === "" ? "" : Number(e.target.value))
                }
              />
            ) : key === "note" || key === "reflection" ? (
              <Textarea
                id={id}
                value={value}
                maxLength={HEALTH_TEXT_LIMIT}
                placeholder={hint}
                onChange={(e) => update(e.target.value)}
              />
            ) : (
              <Input
                id={id}
                value={value}
                maxLength={HEALTH_TEXT_LIMIT}
                required={required}
                placeholder={hint}
                onChange={(e) => update(e.target.value)}
              />
            )}
          </Field>
        );
      })}
    </>
  );
}

export type HealthEditorTarget = {
  kind: HealthRecord["kind"];
  date: string;
  item?: HealthRecord;
};

function mealAt(time: string) {
  if (time < "05:00" || time >= "21:00") return "加餐";
  if (time < "10:30") return "早餐";
  if (time < "14:00") return "午餐";
  return time < "17:00" ? "加餐" : "晚餐";
}

function initialDetails(
  kind: HealthDetails["kind"],
  time: string,
): HealthDetails {
  switch (kind) {
    case "sleep":
      return {
        kind,
        bedtime: "23:30",
        quality: "",
        dream: "",
        awakenings: null,
        energy: "",
      };
    case "mood":
      return { kind, mood: "", stress: "", factors: [], note: "" };
    case "meal":
      return {
        kind,
        meal: mealAt(time),
        food: "",
        tags: [],
        fullness: "",
        waterMl: null,
      };
    default:
      return { kind, values: {} };
  }
}

function recordDetails({ id, version, date, time, ...details }: HealthRecord) {
  return details;
}

export default function HealthEditor({
  target,
  today,
  onClose,
  onSaved,
  onConflict,
  onReload,
  onUnauthorized,
}: {
  target: HealthEditorTarget;
  today: string;
  onClose: () => void;
  onSaved: (date: string, message: string) => void;
  onConflict: () => void;
  onReload?: () => void;
  onUnauthorized: () => void;
}) {
  const { kind, item } = target;
  const create = useCreateRecord();
  const label = healthLabels[kind];
  const [date, setDate] = useState(target.date);
  const [time, setTime] = useState(
    () => item?.time ?? (kind === "sleep" ? "07:00" : beijingTime(new Date())),
  );
  const [data, setData] = useState<HealthDetails>(() =>
    item ? recordDetails(item) : initialDetails(kind, time),
  );
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");

  async function save(remove = false) {
    if (saving) return;
    if (!remove) {
      if ("values" in data) {
        const { error } = validateDimension(data.kind, data.values);
        if (error) return setError(error);
      }
      if (data.kind === "sleep" && data.bedtime === time)
        return setError("入睡和醒来时间不能相同");
      if (data.kind === "mood" && !data.mood) return setError("请选择此刻心情");
      if (data.kind === "meal" && !data.food.trim())
        return setError("请填写吃了什么");
    }
    setSaving(true);
    setError("");
    try {
      const fields = { ...data, date, time };
      if (!item) await create("/api/health-records", fields);
      else
        await request<void>("/api/health-records/" + item.id, {
          method: remove ? "DELETE" : "PUT",
          body: jsonBody({ version: item.version, ...(!remove && fields) }),
        });
      onSaved(
        remove ? target.date : date,
        remove ? "已删除" + label + "记录" : label + "已保存",
      );
    } catch (cause) {
      if (cause instanceof ApiError && cause.status === 401)
        return onUnauthorized();
      const conflict = cause instanceof ApiError && cause.status === 409;
      if (conflict) onConflict();
      setError(
        conflict && !item && kind !== "sleep"
          ? "上次提交已保存，请先核对。再次提交将新增一条记录。"
          : (cause as Error).message,
      );
      setConfirm(false);
      setSaving(false);
    }
  }

  function timeField(
    title: string,
    value: string,
    onChange: (next: string) => void,
  ) {
    return (
      <Field>
        <FieldTitle>{title}</FieldTitle>
        <DatePicker
          type="time"
          label={title}
          value={value}
          onChange={onChange}
          disabled={saving}
        />
      </Field>
    );
  }
  const duration =
    data.kind === "sleep" ? sleepDuration(data.bedtime, time) : null;
  return (
    <Modal
      title={(item ? "编辑" : "记录") + label}
      onClose={() => {
        if (!saving) onClose();
      }}
    >
      <form
        className="editor-form health-editor"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={saving}>
          <FieldGroup className="gap-4">
            <DatePicker
              label={kind === "sleep" ? "醒来日期" : "记录日期"}
              value={date}
              max={today}
              onChange={setDate}
              disabled={saving}
            />
            {"values" in data && (
              <>
                {timeField("记录时间", time, setTime)}
                {data.kind === "body" && (
                  <FieldDescription>
                    按需填写身体感受或测量值，至少一项。
                  </FieldDescription>
                )}
                {data.kind === "connection" && (
                  <FieldDescription>
                    可以单独记录孤独感或归属感，也可以写下今天的经历。
                  </FieldDescription>
                )}
                {data.kind === "growth" && (
                  <FieldDescription>
                    选一项或写下自己的想法即可。
                  </FieldDescription>
                )}
                {data.kind === "water" && (
                  <FieldDescription>
                    随餐已记录的饮水量会自动计入当天，不用重复填写。
                  </FieldDescription>
                )}
                <DimensionFields data={data} onChange={setData} />
              </>
            )}
            {data.kind === "sleep" && duration && (
              <>
                <FieldGroup className="grid grid-cols-2">
                  {timeField("入睡时间", data.bedtime, (bedtime) =>
                    setData({ ...data, bedtime }),
                  )}
                  {timeField("醒来时间", time, setTime)}
                </FieldGroup>
                <FieldDescription aria-live="polite">
                  {duration.label
                    ? (duration.overnight ? "前一天入睡" : "当天入睡") +
                      " · 共睡了 " +
                      duration.label
                    : "入睡和醒来时间不能相同"}
                </FieldDescription>
                <Choices
                  label="睡眠质量（选填）"
                  options={sleepQualities}
                  value={data.quality}
                  onChange={([quality = ""]) => setData({ ...data, quality })}
                />
                <Field>
                  <FieldLabel htmlFor="health-wakes">
                    夜醒次数（选填）
                  </FieldLabel>
                  <Input
                    id="health-wakes"
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="1"
                    value={data.awakenings ?? ""}
                    onChange={(e) =>
                      setData({
                        ...data,
                        awakenings:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </Field>
                <Choices
                  label="做梦情况（选填）"
                  options={dreams}
                  value={data.dream}
                  onChange={([dream = ""]) => setData({ ...data, dream })}
                />
                <Choices
                  label="醒来状态（选填）"
                  options={energyLevels}
                  value={data.energy}
                  onChange={([energy = ""]) => setData({ ...data, energy })}
                />
              </>
            )}
            {data.kind === "mood" && (
              <>
                {timeField("记录时间", time, setTime)}
                <Choices
                  label="此刻心情"
                  options={moods}
                  value={data.mood}
                  onChange={([mood = ""]) => setData({ ...data, mood })}
                />
                <Choices
                  label="压力程度（选填）"
                  options={stresses}
                  value={data.stress}
                  onChange={([stress = ""]) => setData({ ...data, stress })}
                />
                <Choices
                  label="影响因素（可多选）"
                  options={influences}
                  value={data.factors}
                  onChange={(factors) => setData({ ...data, factors })}
                />
                <Field>
                  <FieldLabel htmlFor="health-note">
                    一句话记录（选填）
                  </FieldLabel>
                  <Input
                    id="health-note"
                    placeholder="发生了什么？"
                    maxLength={HEALTH_TEXT_LIMIT}
                    value={data.note}
                    onChange={(e) => setData({ ...data, note: e.target.value })}
                  />
                </Field>
              </>
            )}
            {data.kind === "meal" && (
              <>
                {timeField("用餐时间", time, setTime)}
                <Choices
                  label="餐次"
                  options={meals}
                  value={data.meal}
                  onChange={([meal]) => {
                    if (meal) setData({ ...data, meal });
                  }}
                />
                <Field>
                  <FieldLabel htmlFor="health-food">吃了什么</FieldLabel>
                  <Input
                    id="health-food"
                    required
                    placeholder="例如，鸡蛋、全麦面包和牛奶"
                    maxLength={HEALTH_TEXT_LIMIT}
                    value={data.food}
                    onChange={(e) => setData({ ...data, food: e.target.value })}
                  />
                </Field>
                <Choices
                  label="饮食标签（可多选）"
                  options={foodTags}
                  value={data.tags}
                  onChange={(tags) => setData({ ...data, tags })}
                />
                <Choices
                  label="饱腹感（选填）"
                  options={fullnessLevels}
                  value={data.fullness}
                  onChange={([fullness = ""]) => setData({ ...data, fullness })}
                />
                <Field>
                  <FieldLabel htmlFor="health-water">
                    本次饮水量（ml，选填）
                  </FieldLabel>
                  <Input
                    id="health-water"
                    type="number"
                    min="0"
                    step="1"
                    inputMode="numeric"
                    value={data.waterMl ?? ""}
                    onChange={(e) =>
                      setData({
                        ...data,
                        waterMl:
                          e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                  />
                </Field>
              </>
            )}
            {error && (
              <Alert variant="destructive">
                <AlertDescription>
                  {error}
                  {onReload && (
                    <Button type="button" variant="link" onClick={onReload}>
                      放弃修改并载入最新记录
                    </Button>
                  )}
                </AlertDescription>
              </Alert>
            )}
          </FieldGroup>
        </fieldset>
        <footer className="modal-footer">
          {item && (
            <Button
              type="button"
              className="mr-auto"
              variant="destructive"
              onClick={() => setConfirm(true)}
              disabled={saving}
            >
              <Trash2 data-icon="inline-start" />
              删除
            </Button>
          )}
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            disabled={saving}
          >
            取消
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? "保存中…" : "保存"}
          </Button>
        </footer>
      </form>
      {confirm && item && (
        <ConfirmDialog
          title={"删除这条" + label + "记录？"}
          description={item.date + " " + item.time + "，删除后无法恢复。"}
          action="确认删除"
          busy={saving}
          onCancel={() => setConfirm(false)}
          onConfirm={() => save(true)}
        />
      )}
    </Modal>
  );
}
