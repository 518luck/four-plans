import { useState } from "react";
import { Check, ChevronDown, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import type { ReasoningEffort } from "../../shared/contracts";
import type { ChatModelBinding, getChatModels } from "./aiChatModels";

interface Props {
  groups: ReturnType<typeof getChatModels>["groups"];
  selected: ChatModelBinding | undefined;
  disabled: boolean;
  placeholder: string;
  onChange: (binding: ChatModelBinding) => void;
  effortOptions: readonly { value: ReasoningEffort; label: string }[];
  effort: ReasoningEffort | undefined;
  onEffortChange: (value: ReasoningEffort) => void;
}

export default function BoardChatModelSelect({
  groups,
  selected,
  disabled,
  placeholder,
  onChange,
  effortOptions,
  effort,
  onEffortChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const provider = groups.find(({ id }) => id === selected?.providerId);
  const model = provider?.models.find(({ id }) => id === selected?.model);
  const index = Math.max(
    0,
    effortOptions.findIndex((option) => option.value === effort),
  );
  const level = effortOptions[index]?.label ?? "模型默认";

  return (
    <Popover open={open && !disabled} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="board-chat-model"
            disabled={disabled}
            aria-label={`思考强度：${level}`}
          />
        }
      >
        {level}
        <ChevronDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent side="top" align="end">
        <PopoverTitle>{level}</PopoverTitle>
        {effortOptions.length > 1 && (
          <Slider
            aria-label="思考强度"
            aria-valuetext={level}
            min={0}
            max={effortOptions.length - 1}
            value={index}
            onValueChange={(next) => {
              if (typeof next === "number")
                onEffortChange(effortOptions[next].value);
            }}
          />
        )}
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="outline"
                size="sm"
                className="min-w-0 justify-start"
                aria-label="选择模型"
              />
            }
          >
            模型
            <span className="min-w-0 flex-1 truncate text-left">
              {model?.label ?? placeholder}
            </span>
            <ChevronRight data-icon="inline-end" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            align="end"
            className="max-w-[calc(100vw-2rem)] min-w-48"
          >
            {groups.map((group) => (
              <DropdownMenuGroup key={group.id}>
                <DropdownMenuLabel>{group.name}</DropdownMenuLabel>
                {group.models.map(({ id, label }) => (
                  <DropdownMenuItem
                    key={id}
                    title={`${group.name} · ${id}`}
                    onClick={() => {
                      onChange({ providerId: group.id, model: id });
                      setOpen(false);
                    }}
                  >
                    {label}
                    {group.id === selected?.providerId &&
                      id === selected.model && <Check className="ms-auto" />}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            ))}
            {!groups.length && (
              <DropdownMenuGroup>
                <DropdownMenuLabel>{placeholder}</DropdownMenuLabel>
              </DropdownMenuGroup>
            )}
          </DropdownMenuContent>
        </DropdownMenu>
      </PopoverContent>
    </Popover>
  );
}
