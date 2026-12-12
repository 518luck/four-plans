import SelectField from "./SelectField";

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
    <SelectField
      id={id}
      value={value}
      disabled={disabled}
      onValueChange={onChange}
      items={[
        { value: 0, label: "准时提醒" },
        ...[5, 15, 30].map((minutes) => ({
          value: minutes,
          label: `提前 ${minutes} 分钟`,
        })),
      ]}
    />
  );
}
