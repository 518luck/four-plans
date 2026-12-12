import { useRef, useState, type CSSProperties } from "react";
import { ChevronRight, RotateCcw } from "lucide-react";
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

export interface ChatModelSelectProps {
  models: ReturnType<typeof getChatModels>;
  disabled: boolean;
  loading: boolean;
  onChange: (binding: ChatModelBinding) => void;
  onEffortChange: (value: ReasoningEffort | undefined) => void;
}

export default function ChatModelSelect({
  models,
  disabled,
  loading,
  onChange,
  onEffortChange,
}: ChatModelSelectProps) {
  const {
    groups,
    selected,
    selectedLabel,
    reasoning,
    effort,
    effortOverride,
    effortLabel: level,
  } = models;
  const [open, setOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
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
  const atMax = adjustable && index === levels.length - 1;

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
            data-at-max={atMax}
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
                "--chat-effort": `${(index / (levels.length - 1)) * 100}%`,
              } as CSSProperties
            }
          />
        )}
        <span className="chat-model-summary">
          <span className="chat-model-name truncate">{name}</span>
          {adjustable && <span className="chat-model-level">{level}</span>}
        </span>
      </PopoverTrigger>
      <PopoverContent
        side="top"
        align="end"
        sideOffset={3}
        className="chat-model-panel"
        data-at-max={atMax}
      >
        <div className="chat-model-header">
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
              <ChatModelMenuItems models={models} onChange={selectModel} />
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
        {adjustable && (
          <Slider
            className="chat-model-strength"
            data-sliding={dragging}
            aria-label="思考强度"
            aria-valuetext={level}
            style={{ "--steps": levels.length - 1 } as CSSProperties}
            min={0}
            max={levels.length - 1}
            value={index}
            onValueChange={(next, { reason }) => {
              setDragging(reason === "drag");
              if (typeof next === "number") onEffortChange(levels[next]);
            }}
            onValueCommitted={() => setDragging(false)}
          />
        )}
      </PopoverContent>
    </Popover>
  );
}

export function ChatModelMenuItems({
  models: { groups, defaultModel, selected },
  onChange,
}: Pick<ChatModelSelectProps, "models" | "onChange">) {
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>选择模型</DropdownMenuLabel>
        {defaultModel && (
          <DropdownMenuItem onClick={() => onChange(defaultModel)}>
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
            value={group.id === selected?.providerId ? selected.model : null}
          >
            {group.models.map(({ id, label }) => (
              <DropdownMenuRadioItem
                key={id}
                value={id}
                title={`${group.name} · ${id}`}
                closeOnClick
                onClick={() => onChange({ providerId: group.id, model: id })}
              >
                {label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      ))}
    </>
  );
}
