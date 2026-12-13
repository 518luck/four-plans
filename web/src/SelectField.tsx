import type { ComponentProps } from "react";
import type { LucideIcon } from "lucide-react";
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
  items: readonly {
    value: Value;
    label: string;
    disabled?: boolean;
    Icon?: LucideIcon;
  }[];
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
  const SelectedIcon = items.find((item) => item.value === value)?.Icon;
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
        {SelectedIcon && <SelectedIcon aria-hidden="true" />}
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
              {item.Icon && (
                <item.Icon
                  className="mr-2 inline-block align-text-bottom"
                  aria-hidden="true"
                />
              )}
              {item.label}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
}
