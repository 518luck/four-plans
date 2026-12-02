import {
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type ComponentPropsWithRef,
} from "react";
import Picker from "@rc-component/picker";
import generateConfig from "@rc-component/picker/generate/luxon";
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
import "./plan-picker.css";

const minDate = DateTime.fromISO("0001-01-01");
const maxDate = DateTime.fromISO("9999-12-31");
const dateFormats = ["YYYY/MM/DD", "YYYY-MM-DD"];
const timeFormat = "HH:mm";

function readValue(text: string, isTime: boolean) {
  const parsed = generateConfig.locale.parse(
    zhCN.locale,
    text,
    isTime ? [timeFormat] : dateFormats,
  );
  return parsed && parsed.year > 0
    ? parsed.toFormat(isTime ? timeFormat : "yyyy-MM-dd")
    : "";
}

function PickerInput({
  ref,
  "data-picker-type": type,
  ...props
}: ComponentPropsWithRef<"input"> & { "data-picker-type"?: string }) {
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => input.current!);
  const invalid =
    !!props.value && !readValue(String(props.value), type === "time");
  useLayoutEffect(() => {
    input.current?.setCustomValidity(
      invalid
        ? type === "time"
          ? "请输入有效的 24 小时时间"
          : "请输入有效的年、月、日"
        : "",
    );
  }, [invalid, type]);
  return <input {...props} ref={input} aria-invalid={invalid} />;
}

export default function PlanPicker({
  label,
  type = "date",
  value,
  onChange,
}: {
  label: string;
  type?: "date" | "time";
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const isTime = type === "time";
  return (
    <div
      className="plan-picker-field"
      onKeyDown={(event) => {
        if (open && event.key === "Escape") {
          event.stopPropagation();
          setOpen(false);
        }
        if (event.key === "Enter" && event.target instanceof HTMLInputElement) {
          event.preventDefault();
        }
      }}
    >
      <label htmlFor={id}>{label}</label>
      <Picker<DateTime>
        id={id}
        data-picker-type={type}
        prefixCls="plan-picker"
        picker={type}
        locale={zhCN}
        generateConfig={generateConfig}
        components={{ input: PickerInput }}
        value={value ? DateTime.fromISO(value) : null}
        onBlur={(event) => {
          // Saving the form can happen before the picker commits typed text.
          const input = event.target;
          if (!(input instanceof HTMLInputElement) || !input.validity.valid)
            return;
          const next = readValue(input.value, isTime);
          if (next && next !== value) onChange(next);
        }}
        onChange={(next) => {
          if (!Array.isArray(next) && next?.isValid) {
            onChange(next.toFormat(isTime ? "HH:mm" : "yyyy-MM-dd"));
          }
        }}
        format={isTime ? timeFormat : dateFormats}
        minDate={isTime ? undefined : minDate}
        maxDate={isTime ? undefined : maxDate}
        required
        preserveInvalidOnBlur
        allowClear={false}
        showSecond={false}
        showNow
        previewValue={false}
        needConfirm={isTime}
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
        getPopupContainer={(node) => node.closest(".modal") ?? document.body}
        suffix={isTime ? <Clock3 size={16} /> : <CalendarDays size={16} />}
        prevIcon={<ChevronLeft size={14} />}
        nextIcon={<ChevronRight size={14} />}
        superPrevIcon={<ChevronsLeft size={14} />}
        superNextIcon={<ChevronsRight size={14} />}
        panelRender={
          isTime
            ? (panel) => (
                <>
                  <div className="plan-picker-time-labels" aria-hidden="true">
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
