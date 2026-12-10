import {
  NativeSelect,
  NativeSelectOption,
} from "@/components/ui/native-select";

export default function ReminderAdvanceSelect({
  id,
  value,
  disabled,
  onChange,
}: {
  id?: string;
  value: number;
  disabled?: boolean;
  onChange: (minutes: number) => void;
}) {
  return (
    <NativeSelect
      id={id}
      value={value}
      disabled={disabled}
      onChange={(event) => onChange(Number(event.target.value))}
    >
      <NativeSelectOption value={0}>准时提醒</NativeSelectOption>
      {[5, 15, 30].map((minutes) => (
        <NativeSelectOption key={minutes} value={minutes}>
          提前 {minutes} 分钟
        </NativeSelectOption>
      ))}
    </NativeSelect>
  );
}
