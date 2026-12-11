import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverHeader,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { cn } from "cn";
import { Star } from "lucide-react";
import { useRef, useState } from "react";
import {
  TASK_IMPORTANCE_LEVELS,
  type TaskImportance,
} from "../../shared/contracts";

export default function TaskImportancePicker({
  value,
  onChange,
  disabled,
  taskTitle,
}: {
  value: TaskImportance;
  onChange: (value: TaskImportance) => void;
  disabled?: boolean;
  taskTitle?: string;
}) {
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<TaskImportance | null>(null);
  const selectedStar = useRef<HTMLButtonElement>(null);
  const label = `重要程度：${taskTitle ? `${taskTitle}，` : ""}${value} 星`;
  const displayedValue = preview ?? value;

  function changeOpen(nextOpen: boolean) {
    setOpen(nextOpen);
    setPreview(null);
  }

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger
        render={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            className="task-importance-trigger gap-1 tabular-nums"
            aria-label={label}
            title={label}
            disabled={disabled}
          />
        }
      >
        <Star
          data-icon="inline-start"
          className="fill-current"
          aria-hidden="true"
        />
        {value}
      </PopoverTrigger>
      <PopoverContent
        align="end"
        sideOffset={6}
        initialFocus={selectedStar}
        className="w-max gap-2 p-2.5"
      >
        <PopoverHeader className="flex-row items-center justify-between px-1">
          <PopoverTitle>重要程度</PopoverTitle>
          <span className="text-xs text-muted-foreground tabular-nums">
            {displayedValue} 星
          </span>
        </PopoverHeader>
        <ToggleGroup
          aria-label="星级"
          spacing={1}
          value={[String(value)]}
          disabled={disabled}
          onMouseLeave={() => setPreview(null)}
          onValueChange={([nextValue]) => {
            const level = TASK_IMPORTANCE_LEVELS.find(
              (level) => String(level) === nextValue,
            );
            changeOpen(false);
            if (level !== undefined && level !== value) onChange(level);
          }}
        >
          {TASK_IMPORTANCE_LEVELS.map((level) => (
            <ToggleGroupItem
              key={level}
              ref={level === value ? selectedStar : undefined}
              value={String(level)}
              aria-label={`${level} 星`}
              className="size-9 p-0"
              onMouseEnter={() => setPreview(level)}
            >
              <Star
                aria-hidden="true"
                className={cn(
                  "transition-colors",
                  level <= displayedValue
                    ? "fill-current"
                    : "text-muted-foreground",
                )}
              />
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </PopoverContent>
    </Popover>
  );
}
