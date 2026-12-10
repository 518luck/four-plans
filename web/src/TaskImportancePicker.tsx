import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Star } from "lucide-react";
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
  const label = `重要程度：${taskTitle ? `${taskTitle}，` : ""}${value} 星`;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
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
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" aria-label="重要程度">
        <DropdownMenuGroup>
          <DropdownMenuLabel>重要程度</DropdownMenuLabel>
          <DropdownMenuRadioGroup
            value={String(value)}
            onValueChange={(next) => {
              const level = TASK_IMPORTANCE_LEVELS.find(
                (level) => String(level) === next,
              );
              if (level !== undefined && level !== value) onChange(level);
            }}
          >
            {TASK_IMPORTANCE_LEVELS.map((level) => (
              <DropdownMenuRadioItem
                key={level}
                value={String(level)}
                closeOnClick
              >
                <span className="flex gap-0.5" aria-hidden="true">
                  {TASK_IMPORTANCE_LEVELS.map((star) => (
                    <Star
                      key={star}
                      className={star <= level ? "fill-current" : undefined}
                    />
                  ))}
                </span>
                {level} 星
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
