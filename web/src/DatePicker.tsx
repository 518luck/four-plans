import {
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ComponentPropsWithRef,
} from "react";
import Picker from "@rc-component/picker";
import luxonConfig from "@rc-component/picker/generate/luxon";
import zhCN from "@rc-component/picker/locale/zh_CN";
import { DateTime } from "luxon";
import {
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Clock3,
} from "lucide-react";
import "./date-picker.css";

const zone = "Asia/Shanghai";
const fromValue = (value: string) => DateTime.fromISO(value, { zone });
const minDate = fromValue("0001-01-01");
const maxDate = fromValue("9999-12-31");
const monthLocale = { ...zhCN, now: "本月" };
const formats = {
  date: ["YYYY/MM/DD", "YYYY-MM-DD"],
  month: ["YYYY年MM月", "YYYY-MM", "YYYY/MM"],
  time: ["HH:mm"],
  datetime: ["YYYY/MM/DD HH:mm", "YYYY-MM-DD HH:mm", "YYYY-MM-DD[T]HH:mm"],
};
const valueFormats = {
  date: "yyyy-MM-dd",
  month: "yyyy-MM",
  time: "HH:mm",
  datetime: "yyyy-MM-dd'T'HH:mm",
};

type PickerType = keyof typeof formats;
const generateConfig = {
  ...luxonConfig,
  getNow: () => DateTime.now().setZone(zone),
  locale: {
    ...luxonConfig.locale,
    parse(locale: string, text: string, patterns: string[]) {
      for (const pattern of patterns) {
        const date = DateTime.fromFormat(
          text,
          pattern
            .replaceAll("Y", "y")
            .replaceAll("D", "d")
            .replace("[T]", "'T'"),
          { locale: locale.replace("_", "-"), zone },
        );
        if (date.isValid && date.year >= 1 && date.year <= 9999) return date;
      }
      return null;
    },
  },
};

function readValue(text: string, type: PickerType) {
  const parsed = generateConfig.locale.parse(zhCN.locale, text, formats[type]);
  return parsed?.toFormat(valueFormats[type]) ?? "";
}

function PickerInput({
  ref,
  "data-picker-type": type,
  "data-picker-min": min,
  "data-picker-max": max,
  ...props
}: ComponentPropsWithRef<"input"> & {
  "data-picker-type": PickerType;
  "data-picker-min"?: string;
  "data-picker-max"?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!);
  const value = props.value ? readValue(String(props.value), type) : "";
  let error = "";
  if (props.value && !value) error = "请输入有效的日期或时间";
  else if (value && ((min && value < min) || (max && value > max)))
    error = "请选择可用范围内的日期";
  useLayoutEffect(() => {
    input.current?.setCustomValidity(error);
  }, [error]);
  return <input {...props} ref={input} aria-invalid={Boolean(error)} />;
}

export default function DatePicker({
  label,
  type = "date",
  value,
  onChange,
  min,
  max,
  disabled,
  hideLabel,
  placeholder,
  required = true,
}: {
  label: string;
  type?: PickerType;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  disabled?: boolean;
  hideLabel?: boolean;
  placeholder?: string;
  required?: boolean;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const selected = useMemo(() => (value ? fromValue(value) : null), [value]);
  const isTime = type === "time";
  const isDateTime = type === "datetime";
  return (
    <div
      className="date-picker-field"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          setOpen(false);
        }
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
        }
      }}
    >
      {!hideLabel && <label htmlFor={id}>{label}</label>}
      <Picker<DateTime>
        id={id}
        aria-label={hideLabel ? label : undefined}
        data-picker-type={type}
        data-picker-min={min}
        data-picker-max={max}
        prefixCls="date-picker"
        rootClassName={isDateTime ? "date-picker-with-time" : undefined}
        picker={isDateTime ? "date" : type}
        locale={type === "month" ? monthLocale : zhCN}
        generateConfig={generateConfig}
        components={{ input: PickerInput }}
        value={selected}
        placeholder={placeholder ?? zhCN[`${isDateTime ? "date" : type}Select`]}
        disabled={disabled}
        onBlur={(event) => {
          // Saving the form can happen before the picker commits typed text.
          const input = event.target;
          if (!(input instanceof HTMLInputElement) || !input.validity.valid)
            return;
          const next = readValue(input.value, type);
          if (next && next !== value) onChange(next);
        }}
        onChange={(next) => {
          if (!Array.isArray(next) && next?.isValid) {
            onChange(next.toFormat(valueFormats[type]));
          }
        }}
        format={formats[type]}
        minDate={isTime ? undefined : min ? fromValue(min) : minDate}
        maxDate={isTime ? undefined : max ? fromValue(max) : maxDate}
        required={required}
        preserveInvalidOnBlur
        allowClear={false}
        showTime={isDateTime ? { showSecond: false } : undefined}
        showSecond={false}
        showNow
        previewValue={false}
        needConfirm={isTime || isDateTime}
        open={open}
        onOpenChange={setOpen}
        placement={isTime ? "bottomRight" : "bottomLeft"}
        popupAlign={{
          overflow: {
            adjustX: true,
            adjustY: true,
            shiftX: true,
            shiftY: true,
          },
        }}
        getPopupContainer={(node) =>
          node.closest("dialog, .modal") ?? document.body
        }
        suffix={
          isTime ? (
            <Clock3 size={16} aria-hidden="true" />
          ) : (
            <CalendarDays size={16} aria-hidden="true" />
          )
        }
        prevIcon={<ChevronLeft size={14} />}
        nextIcon={<ChevronRight size={14} />}
        superPrevIcon={<ChevronsLeft size={14} />}
        superNextIcon={<ChevronsRight size={14} />}
        panelRender={
          isTime
            ? (panel) => (
                <>
                  <div className="date-picker-time-labels" aria-hidden="true">
                    <span>小时</span>
                    <span>分钟</span>
                  </div>
                  {panel}
                </>
              )
            : undefined
        }
      />
    </div>
  );
}
