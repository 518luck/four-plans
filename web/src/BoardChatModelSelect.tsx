import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Check, ChevronDown, ChevronLeft, ChevronRight } from "lucide-react";
import type { ReasoningEffort } from "../../shared/contracts";
import type { ChatModelBinding, getChatModels } from "./aiChatModels";
import "./board-chat-model.css";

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

function moveBetweenModels(event: KeyboardEvent<HTMLDivElement>) {
  const options = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="option"]'),
  );
  const index = options.indexOf(document.activeElement as HTMLButtonElement);
  if (index < 0) return;
  let next: number;
  switch (event.key) {
    case "ArrowDown":
      next = (index + 1) % options.length;
      break;
    case "ArrowUp":
      next = (index - 1 + options.length) % options.length;
      break;
    case "Home":
      next = 0;
      break;
    case "End":
      next = options.length - 1;
      break;
    default:
      return;
  }
  event.preventDefault();
  options[next].focus();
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
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const slider = useRef<HTMLInputElement>(null);
  const modelEntry = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [modelsOpen, setModelsOpen] = useState(false);
  const provider = groups.find(({ id }) => id === selected?.providerId);
  const model = provider?.models.find(({ id }) => id === selected?.model);
  const index = Math.max(
    0,
    effortOptions.findIndex((option) => option.value === effort),
  );
  const level = effortOptions[index]?.label ?? "模型默认";

  useEffect(() => {
    if (disabled) panel.current?.hidePopover();
  }, [disabled]);

  useEffect(() => {
    if (!modelsOpen) return;
    const current =
      panel.current?.querySelector<HTMLButtonElement>(
        '[role="option"][tabindex="0"]',
      ) ?? panel.current?.querySelector<HTMLButtonElement>(".board-model-back");
    current?.focus({ preventScroll: true });
    current?.scrollIntoView({ block: "nearest" });
    return () => modelEntry.current?.focus({ preventScroll: true });
  }, [modelsOpen]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="board-chat-model"
        popoverTarget={id}
        aria-label={`思考强度：${level}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        disabled={disabled}
      >
        {level}
        <ChevronDown size={13} aria-hidden="true" />
      </button>
      <div
        ref={panel}
        id={id}
        popover="auto"
        role="dialog"
        aria-label={modelsOpen ? "选择模型" : "思考强度"}
        className="board-model-popover"
        onBeforeToggle={(event) => {
          const shown = event.newState === "open";
          setOpen(shown);
          setModelsOpen(false);
        }}
        onToggle={(event) => {
          if (event.newState === "open") {
            (slider.current ?? modelEntry.current)?.focus({
              preventScroll: true,
            });
          }
        }}
        onBlur={(event) => {
          const next = event.relatedTarget;
          if (
            next &&
            next !== trigger.current &&
            !event.currentTarget.contains(next)
          )
            event.currentTarget.hidePopover();
        }}
      >
        {modelsOpen ? (
          <>
            <header className="board-model-header">
              <button
                type="button"
                className="board-model-back"
                aria-label="返回思考强度"
                onClick={() => setModelsOpen(false)}
              >
                <ChevronLeft size={16} aria-hidden="true" />
                模型
              </button>
            </header>
            {groups.length ? (
              <div
                role="listbox"
                aria-label="可用模型"
                className="board-model-list"
                onKeyDown={moveBetweenModels}
              >
                {groups.map((group) => (
                  <div key={group.id} role="group" aria-label={group.name}>
                    <div className="board-model-provider" aria-hidden="true">
                      {group.name}
                    </div>
                    {group.models.map(({ id, label }) => {
                      const active =
                        group.id === selected?.providerId &&
                        id === selected.model;
                      return (
                        <button
                          type="button"
                          key={id}
                          role="option"
                          aria-selected={active}
                          tabIndex={
                            active ||
                            (!selected &&
                              group === groups[0] &&
                              id === group.models[0].id)
                              ? 0
                              : -1
                          }
                          title={`${group.name} · ${id}`}
                          onClick={() => {
                            onChange({ providerId: group.id, model: id });
                            panel.current?.hidePopover();
                            trigger.current?.focus({ preventScroll: true });
                          }}
                        >
                          <span className="board-model-name">{label}</span>
                          {active && <Check size={15} aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            ) : (
              <p className="board-model-empty">{placeholder}</p>
            )}
          </>
        ) : (
          <>
            <div className="board-effort-level">{level}</div>
            {effortOptions.length > 1 && (
              <div className="board-effort-slider">
                <div className="board-effort-scale" aria-hidden="true">
                  {effortOptions.map((option, position) => (
                    <i
                      key={option.value}
                      className={position === index ? "is-current" : undefined}
                    />
                  ))}
                </div>
                <input
                  ref={slider}
                  type="range"
                  aria-label="思考强度"
                  aria-valuetext={level}
                  min={0}
                  max={effortOptions.length - 1}
                  step={1}
                  value={index}
                  onChange={(event) =>
                    onEffortChange(
                      effortOptions[event.currentTarget.valueAsNumber].value,
                    )
                  }
                />
              </div>
            )}
            <button
              ref={modelEntry}
              type="button"
              className="board-model-entry"
              onClick={() => setModelsOpen(true)}
              title={
                provider && model
                  ? `${provider.name} · ${model.id}`
                  : placeholder
              }
            >
              模型
              <span className="board-model-name">
                {model?.label ?? placeholder}
              </span>
              <ChevronRight size={14} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </>
  );
}
