import { useState } from "react";
import { Check, ChevronDown } from "lucide-react";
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
  models: ReturnType<typeof getChatModels>;
  disabled: boolean;
  loading: boolean;
  onChange: (binding: ChatModelBinding) => void;
  onEffortChange: (value: ReasoningEffort) => void;
}

export default function ChatModelSelect({
  models: {
    groups,
    selected,
    selectedLabel,
    reasoning,
    effort,
    effortLabel: level,
  },
  disabled,
  loading,
  onChange,
  onEffortChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const placeholder = loading
    ? "加载模型…"
    : groups.length
      ? "选择模型"
      : "暂无模型";
  const unavailable = disabled || loading || !groups.length;

  return (
    <Popover open={open && !unavailable} onOpenChange={setOpen}>
      <PopoverTrigger
        render={
          <Button
            variant="ghost"
            size="sm"
            className="chat-model"
            disabled={unavailable}
            aria-label={`思考强度：${level}`}
          />
        }
      >
        {level}
        <ChevronDown data-icon="inline-end" />
      </PopoverTrigger>
      <PopoverContent side="top" align="end">
        <PopoverTitle>{level}</PopoverTitle>
        {reasoning && effort && reasoning.levels.length > 1 && (
          <Slider
            aria-label="思考强度"
            aria-valuetext={level}
            min={0}
            max={reasoning.levels.length - 1}
            value={reasoning.levels.indexOf(effort)}
            onValueChange={(next) => {
              if (typeof next === "number")
                onEffortChange(reasoning.levels[next]);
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
              {selectedLabel ?? placeholder}
            </span>
            <ChevronDown data-icon="inline-end" />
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
                    className="wrap-anywhere"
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
          </DropdownMenuContent>
        </DropdownMenu>
      </PopoverContent>
    </Popover>
  );
}
