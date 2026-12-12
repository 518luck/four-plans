import { useRef, useState, type CSSProperties } from "react";
import {
  ChevronRight,
  Infinity as InfinityIcon,
  RotateCcw,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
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
  onEffortChange: (value: ReasoningEffort | undefined) => void;
}

export default function ChatModelSelect({
  models: {
    groups,
    defaultModel,
    selected,
    selectedLabel,
    reasoning,
    effort,
    effortOverride,
    effortLabel: level,
  },
  disabled,
  loading,
  onChange,
  onEffortChange,
}: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const placeholder = loading
    ? "加载模型…"
    : groups.length
      ? "选择模型"
      : "暂无模型";
  const name = selectedLabel ?? placeholder;
  const unavailable = disabled || loading || !groups.length;
  const levels = reasoning?.levels;
  const adjustable = levels && levels.length > 1 && effort !== undefined;
  const index = adjustable ? levels.indexOf(effort) : 0;

  function selectModel(binding: ChatModelBinding) {
    if (
      binding.providerId !== selected?.providerId ||
      binding.model !== selected.model
    ) {
      onChange(binding);
    }
    setOpen(false);
  }

  return (
    <Popover open={open && !unavailable} onOpenChange={setOpen}>
      <PopoverTrigger
        ref={trigger}
        render={
          <Button
            variant="ghost"
            size="sm"
            className="chat-model"
            disabled={unavailable}
            aria-label={`${name}，思考强度：${level}`}
            title={`${name} · ${level}`}
          />
        }
      >
        {adjustable && (
          <span
            aria-hidden="true"
            className="chat-model-meter"
            style={
              {
                "--fill": `${(index / (levels.length - 1)) * 100}%`,
              } as CSSProperties
            }
          />
        )}
        <span className="chat-model-summary">
          <Zap fill="currentColor" aria-hidden="true" />
          <span className="chat-model-name truncate">{name}</span>
          {adjustable && <span className="chat-model-level">{level}</span>}
        </span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={3}
        className="chat-model-panel"
      >
        <div className="chat-model-header">
          {adjustable && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="最快响应"
              title="最快响应"
              onClick={() => onEffortChange(levels[0])}
            >
              <Zap fill="currentColor" />
            </Button>
          )}
          <PopoverTitle>{level}</PopoverTitle>
          {adjustable && (
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="恢复默认思考强度"
              title="恢复默认思考强度"
              disabled={!effortOverride}
              onClick={() => onEffortChange(undefined)}
            >
              <RotateCcw />
            </Button>
          )}
          <DropdownMenu modal={false}>
            <DropdownMenuTrigger
              render={
                <Button
                  variant="ghost"
                  size="sm"
                  className="chat-model-choose"
                  aria-label="选择模型"
                />
              }
            >
              <span className="truncate">{name}</span>
              <ChevronRight data-icon="inline-end" />
            </DropdownMenuTrigger>
            <DropdownMenuContent
              anchor={trigger}
              align="end"
              side="top"
              sideOffset={3}
              className="chat-model-list"
              aria-label="选择模型"
            >
              <DropdownMenuGroup>
                <DropdownMenuLabel>选择模型</DropdownMenuLabel>
                {defaultModel && (
                  <DropdownMenuItem onClick={() => selectModel(defaultModel)}>
                    <span>
                      默认<small>新聊天使用的模型</small>
                    </span>
                  </DropdownMenuItem>
                )}
              </DropdownMenuGroup>
              {groups.map((group) => (
                <DropdownMenuGroup key={group.id}>
                  {groups.length > 1 && (
                    <DropdownMenuLabel>{group.name}</DropdownMenuLabel>
                  )}
                  <DropdownMenuRadioGroup
                    value={
                      group.id === selected?.providerId ? selected.model : null
                    }
                  >
                    {group.models.map(({ id, label }) => (
                      <DropdownMenuRadioItem
                        key={id}
                        value={id}
                        title={`${group.name} · ${id}`}
                        closeOnClick
                        onClick={() =>
                          selectModel({ providerId: group.id, model: id })
                        }
                      >
                        {label}
                      </DropdownMenuRadioItem>
                    ))}
                  </DropdownMenuRadioGroup>
                </DropdownMenuGroup>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {adjustable && (
          <div className="chat-model-strength">
            <Slider
              aria-label="思考强度"
              aria-valuetext={level}
              style={{ "--steps": levels.length - 1 } as CSSProperties}
              min={0}
              max={levels.length - 1}
              value={index}
              onValueChange={(next) => {
                if (typeof next === "number") onEffortChange(levels[next]);
              }}
            />
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="最高思考强度"
              title="最高思考强度"
              onClick={() => onEffortChange(levels[levels.length - 1])}
            >
              <InfinityIcon />
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
