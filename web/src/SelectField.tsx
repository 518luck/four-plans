import type { ComponentProps } from "react";
import { cn } from "cn";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

type SelectFieldProps<Value extends string | number> = Pick<
  ComponentProps<typeof SelectTrigger>,
  | "id"
  | "ref"
  | "autoFocus"
  | "disabled"
  | "size"
  | "aria-label"
  | "aria-labelledby"
  | "aria-describedby"
> & {
  items: readonly { value: Value; label: string; disabled?: boolean }[];
  value: Value;
  onValueChange: (value: Value) => void;
  required?: boolean;
  className?: string;
  contentClassName?: string;
};

export default function SelectField<Value extends string | number>({
  items,
  value,
  onValueChange,
  disabled,
  required,
  className,
  contentClassName,
  ...trigger
}: SelectFieldProps<Value>) {
  return (
    <Select
      items={items}
      value={value}
      disabled={disabled}
      required={required}
      onValueChange={(next) => {
        if (next !== null) onValueChange(next);
      }}
    >
      <SelectTrigger className={cn("w-full min-w-0", className)} {...trigger}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent className={contentClassName}>
        <SelectGroup>
          {items.map((item) => (
            <SelectItem
              key={item.value}
              value={item.value}
              disabled={item.disabled}
            >
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
