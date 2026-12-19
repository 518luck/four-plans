import { beijingDate } from "../../shared/planDates.mts";
import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { DateTime } from "luxon";
import luxon from "@rc-component/picker/generate/luxon";
import zhCN from "@rc-component/picker/locale/zh_CN";
import type { PanelMode } from "@rc-component/picker/interface";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field, FieldLabel } from "@/components/ui/field";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
} from "@/components/ui/input-group";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { DeferredSection, LoadFailure } from "./LazySection";
import { DatePanel, preloadDatePanel } from "./datePickerPanel";
import "./date-picker.css";

const zone = "Asia/Shanghai";
const calendarPanelProps = {
  locale: zhCN,
  generateConfig: { ...luxon, getNow: () => DateTime.now().setZone(zone) },
  prevIcon: <ChevronLeft />,
  nextIcon: <ChevronRight />,
  superPrevIcon: <ChevronsLeft />,
  superNextIcon: <ChevronsRight />,
};
const timeOptions = { format: "HH:mm", showSecond: false };
const formats = {
  time: ["HH:mm"],
  date: ["yyyy/MM/dd", "yyyy-MM-dd"],
  month: ["yyyy年MM月", "yyyy-MM", "yyyy/MM"],
  datetime: ["yyyy/MM/dd HH:mm", "yyyy-MM-dd HH:mm", "yyyy-MM-dd'T'HH:mm"],
} as const;
const valueFormats = {
  time: "HH:mm",
  date: "yyyy-MM-dd",
  month: "yyyy-MM",
  datetime: "yyyy-MM-dd'T'HH:mm",
} as const;

type CalendarType = keyof typeof formats;

type Props = {
  type?: CalendarType;
  id?: string;
  button?: boolean;
  label: string;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  placeholder?: string;
  required?: boolean;
  onValidityChange?: (valid: boolean) => void;
  panelAction?: { label: string; onClick: () => void };
  dayNote?: (date: string) => string | undefined;
};

function inRange(date: string, min?: string, max?: string) {
  return (!min || date >= min) && (!max || date <= max);
}

function clampDateTime(date: string, min?: string, max?: string) {
  return min && date < min ? min : max && date > max ? max : date;
}

function parse(text: string, type: CalendarType) {
  for (const format of formats[type]) {
    const date = DateTime.fromFormat(text, format, { zone });
    if (date.isValid && date.year >= 1 && date.year <= 9999) {
      return date.toFormat(valueFormats[type]);
    }
  }
  return "";
}

// RC Picker renders calendar cells in a table. Give the grid one tab stop
// and use its actual column count for days, months and years.
function navigateGrid(event: KeyboardEvent<HTMLDivElement>) {
  const target = event.target as HTMLElement;
  const table = target.closest("tbody");
  if (!table || !(target instanceof HTMLButtonElement)) return;
  const columns = table.rows[0].cells.length;
  const offsets: Record<string, number> = {
    ArrowLeft: -1,
    ArrowRight: 1,
    ArrowUp: -columns,
    ArrowDown: columns,
  };
  const offset = offsets[event.key];
  if (!offset) return;
  event.preventDefault();
  const cells = Array.from(table.querySelectorAll("button"));
  cells[cells.indexOf(target) + offset]?.focus();
}

export type CalendarMode = PanelMode;

// Inline month view shares the popover's Beijing clock, controls and arrow keys.
export function CalendarPanel({
  value,
  onChange,
  mode,
  onModeChange,
  onSelectDay,
  renderDay,
}: {
  value: string;
  onChange: (date: string) => void;
  mode: CalendarMode;
  onModeChange: (mode: CalendarMode) => void;
  onSelectDay: () => void;
  renderDay: (date: string) => { note: string; content: ReactNode };
}) {
  const selected = DateTime.fromISO(value, { zone });
  return (
    <DatePanel>
      {(PickerPanel) => (
        <div onKeyDown={navigateGrid}>
          <PickerPanel
            {...calendarPanelProps}
            tabIndex={-1}
            value={selected}
            pickerValue={selected}
            mode={mode}
            onPanelChange={(_, next) => onModeChange(next)}
            onSelect={() => {
              if (mode === "date") onSelectDay();
            }}
            onPickerValueChange={(date) =>
              onChange(date.toFormat(valueFormats.date))
            }
            cellRender={(date, info) => {
              if (!DateTime.isDateTime(date)) return info.originNode;
              if (info.type !== "date")
                return <button type="button">{info.originNode}</button>;
              const iso = date.toFormat(valueFormats.date);
              const { note, content } = renderDay(iso);
              return (
                <button
                  type="button"
                  aria-label={date.toFormat("yyyy年M月d日")}
                  aria-description={note || undefined}
                  title={note || undefined}
                  aria-pressed={iso === value}
                  tabIndex={iso === value ? 0 : -1}
                >
                  <span>{date.day}</span>
                  {content}
                </button>
              );
            }}
          />
        </div>
      )}
    </DatePanel>
  );
}

export default function DatePicker({
  type = "date",
  id: fieldId,
  button,
  label,
  value,
  min,
  max,
  disabled,
  hideLabel,
  placeholder,
  required = true,
  onChange,
  onValidityChange,
  dayNote,
  panelAction,
}: Props) {
  const autoId = useId();
  const id = fieldId ?? autoId;
  const picker = type === "datetime" ? "date" : type;
  const hasTime = type === "time" || type === "datetime";
  const [mode, setMode] = useState<PanelMode>(picker);
  const selected = useMemo(
    () => (value ? DateTime.fromISO(value, { zone }) : null),
    [value],
  );
  const input = useRef<HTMLInputElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  // 首次打开才加载面板。关闭后保留弹层组件，让它完成退场和焦点恢复。
  const [open, setOpen] = useState<"input" | "panel" | false>();
  const [draft, setDraft] = useState<{ value: string; text: string }>();
  const text =
    draft?.value === value
      ? draft.text
      : (selected?.toFormat(formats[type][0]) ?? "");
  const parsed = parse(text, type);
  const error =
    text && !parsed
      ? "请输入有效的日期或时间"
      : parsed && !inRange(parsed, min, max)
        ? "请选择可用范围内的日期"
        : "";
  const valid = !error && (!required || Boolean(parsed));
  useLayoutEffect(() => {
    input.current?.setCustomValidity(error);
    onValidityChange?.(valid);
  }, [error, onValidityChange, valid]);
  const today = beijingDate();
  const shortcut = type === "month" ? today.slice(0, 7) : today;
  const start = DateTime.fromISO(min ?? "0001-01-01", { zone });
  const end = DateTime.fromISO(max ?? "9999-12-31", { zone });

  function disabledDate(date: DateTime, { type }: { type: PanelMode }) {
    // A month or year remains reachable if any day in it is allowed.
    if (type === "decade") {
      const first = Math.floor(date.year / 10) * 10;
      return first > end.year || first + 9 < start.year;
    }
    const unit = type === "year" || type === "month" ? type : "day";
    return date.startOf(unit) > end || date.endOf(unit) < start;
  }

  function choose(next: string) {
    setDraft(undefined);
    onChange(clampDateTime(next, min, max));
    if (!hasTime) setOpen(false);
  }

  const timeOnly = type === "time";
  const Icon = timeOnly ? Clock : CalendarDays;

  function focusTarget() {
    const panel = popup.current;
    return (
      panel?.querySelector<HTMLElement>(
        ".rc-picker-cell-selected button:enabled",
      ) ??
      panel?.querySelector<HTMLElement>(
        ".rc-picker-cell-today button:enabled",
      ) ??
      panel?.querySelector<HTMLElement>(
        "tbody button:enabled, [role=option][aria-selected=true]",
      )
    );
  }

  function togglePanel(next: boolean) {
    if (next) setMode(picker);
    setOpen(next && "panel");
  }

  return (
    <Popover open={Boolean(open) && !disabled} onOpenChange={togglePanel}>
      {button || timeOnly ? (
        <PopoverTrigger
          onPointerEnter={preloadDatePanel}
          onFocus={preloadDatePanel}
          id={id}
          disabled={disabled}
          aria-label={`选择${label}，当前为 ${value}`}
          render={
            <Button
              type="button"
              variant={timeOnly ? "outline" : "ghost"}
              size={timeOnly ? "default" : "sm"}
              className={
                timeOnly
                  ? "time-picker-trigger justify-between tabular-nums"
                  : undefined
              }
            />
          }
        >
          {timeOnly
            ? value
            : selected?.setLocale("zh-CN").toFormat("yyyy年M月d日 cccc")}
          <Icon data-icon="inline-end" aria-hidden="true" />
        </PopoverTrigger>
      ) : (
        <Field
          className="date-picker-field"
          data-invalid={Boolean(error)}
          data-disabled={disabled}
        >
          {!hideLabel && <FieldLabel htmlFor={id}>{label}</FieldLabel>}
          <InputGroup data-disabled={disabled}>
            <InputGroupInput
              id={id}
              ref={input}
              aria-label={hideLabel ? label : undefined}
              aria-invalid={Boolean(error)}
              placeholder={placeholder ?? formats[type][0].toUpperCase()}
              value={text}
              disabled={disabled}
              required={required}
              onClick={() => {
                if (open) return;
                setMode(picker);
                setOpen("input");
              }}
              onChange={(event) => {
                const text = event.target.value;
                const next = parse(text, type);
                const valid = Boolean(next) && inRange(next, min, max);
                const empty = !text && !required;
                setDraft({ value: valid || empty ? next : value, text });
                if ((valid || empty) && next !== value) onChange(next);
              }}
              onBlur={() => {
                if (!error) setDraft(undefined);
              }}
              onKeyDown={(event) => {
                if (event.key === "Escape" && open) {
                  event.preventDefault();
                  event.stopPropagation();
                  setOpen(false);
                }
                if (event.key === "Enter") event.preventDefault();
                if (event.key === "ArrowDown" && event.altKey) {
                  event.preventDefault();
                  if (open) focusTarget()?.focus();
                  else togglePanel(true);
                }
              }}
            />
            <InputGroupAddon align="inline-end">
              <PopoverTrigger
                onPointerEnter={preloadDatePanel}
                onFocus={preloadDatePanel}
                render={
                  <InputGroupButton
                    size="icon-xs"
                    disabled={disabled}
                    aria-label={`选择${label}`}
                  />
                }
              >
                <CalendarDays />
              </PopoverTrigger>
            </InputGroupAddon>
          </InputGroup>
        </Field>
      )}
      {open !== undefined && (
        <DeferredSection
          fallback={
            <PopoverContent
              key="loading"
              align={hasTime ? "end" : "center"}
              initialFocus={false}
              aria-label={label}
            >
              <span role="status">正在加载{label}…</span>
            </PopoverContent>
          }
          failure={
            <PopoverContent aria-label={label}>
              <LoadFailure compact />
            </PopoverContent>
          }
        >
          <DatePanel>
            {(PickerPanel) => (
              <PopoverContent
                ref={popup}
                align={hasTime ? "end" : "center"}
                className="date-picker-popup max-h-(--available-height) w-fit max-w-[calc(100vw-2rem)] gap-2 overflow-y-auto rounded-(--radius-menu) p-(--spacing-picker-inset)"
                aria-label={label}
                initialFocus={open === "panel" ? focusTarget : false}
                onKeyDown={navigateGrid}
              >
                <PickerPanel
                  tabIndex={-1}
                  {...calendarPanelProps}
                  picker={picker}
                  value={selected}
                  minDate={start}
                  maxDate={end}
                  disabledDate={disabledDate}
                  showTime={type === "datetime" ? timeOptions : undefined}
                  showSecond={false}
                  onPanelChange={(_, next) => setMode(next)}
                  onSelect={(date) => {
                    if (mode === picker)
                      choose(date.toFormat(valueFormats[type]));
                  }}
                  cellRender={(date, info) => {
                    if (!DateTime.isDateTime(date)) return info.originNode;
                    const note =
                      info.type === "date"
                        ? dayNote?.(date.toFormat(valueFormats.date))
                        : undefined;
                    return (
                      <button
                        type="button"
                        aria-label={
                          info.type === "date"
                            ? date.toFormat("yyyy年M月d日")
                            : undefined
                        }
                        aria-description={note}
                        title={note}
                        className={note ? "date-picker-noted" : undefined}
                        tabIndex={-1}
                        disabled={disabledDate(date, info)}
                      >
                        {info.originNode}
                      </button>
                    );
                  }}
                />
                <div className="flex justify-end gap-1 border-t border-border pt-2">
                  {hasTime ? (
                    <Button
                      type="button"
                      size="sm"
                      className="rounded-(--radius-picker-item)"
                      onClick={() => setOpen(false)}
                    >
                      完成
                    </Button>
                  ) : (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="flex-1 rounded-(--radius-picker-item)"
                      disabled={!inRange(shortcut, min, max)}
                      onClick={() => choose(shortcut)}
                    >
                      {type === "month" ? "本月" : "今天"}
                    </Button>
                  )}
                  {panelAction && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="flex-1"
                      onClick={() => {
                        setOpen(false);
                        panelAction.onClick();
                      }}
                    >
                      {panelAction.label}
                    </Button>
                  )}
                </div>
              </PopoverContent>
            )}
          </DatePanel>
        </DeferredSection>
      )}
    </Popover>
  );
}
