import {
  useId,
  useLayoutEffect,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { roleMentionAt, type chatRoleOptions } from "./aiChatRoles";

export type ChatRoleMention = {
  options: ReturnType<typeof chatRoleOptions>;
  onSelect: (value: string) => void;
};

export function useChatRoleMention(
  input: RefObject<HTMLTextAreaElement | null>,
  draft: string,
  onChange: (text: string) => void,
  roles?: ChatRoleMention,
) {
  const listId = useId();
  const [cursor, setCursor] = useState<number>();
  const [index, setIndex] = useState(0);
  const mention =
    roles && cursor !== undefined
      ? roleMentionAt(draft, cursor, roles.options)
      : undefined;
  const active = mention?.matches[index] ? index : 0;
  const activeId = mention ? listId + "-" + active : undefined;
  useLayoutEffect(() => {
    if (activeId)
      document.getElementById(activeId)?.scrollIntoView({ block: "nearest" });
  }, [activeId]);

  function close() {
    setCursor(undefined);
  }
  function choose(value: string) {
    const field = input.current;
    if (!field || !roles || !mention) return;
    close();
    field.setRangeText("", mention.start, mention.end, "start");
    onChange(field.value);
    roles.onSelect(value);
    field.focus({ preventScroll: true });
  }
  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (!mention || event.shiftKey) return;
    const count = mention.matches.length;
    switch (event.key) {
      case "ArrowUp":
      case "ArrowDown":
        setIndex(
          (active + (event.key === "ArrowDown" ? 1 : -1) + count) % count,
        );
        break;
      case "Enter":
      case "Tab":
        choose(mention.matches[active].value);
        break;
      case "Escape":
        close();
        break;
      default:
        return;
    }
    event.preventDefault();
  }

  return {
    onKeyDown,
    props: roles && {
      "aria-autocomplete": "list" as const,
      "aria-controls": mention ? listId : undefined,
      "aria-activedescendant": activeId,
      onBlur: close,
      onSelect: () => {
        const field = input.current;
        if (field?.selectionStart !== cursor || field?.selectionEnd !== cursor)
          close();
      },
      onInput: () => {
        setIndex(0);
        setCursor(input.current?.selectionStart);
      },
    },
    popup: mention && (
      <Popover
        open
        onOpenChange={(open) => {
          if (!open) close();
        }}
      >
        <PopoverContent
          anchor={input}
          side="top"
          align="start"
          sideOffset={12}
          initialFocus={false}
          finalFocus={false}
          className="w-60 max-w-(--available-width) gap-0 p-1"
          onMouseDown={(event) => event.preventDefault()}
        >
          <div
            id={listId}
            role="listbox"
            aria-label="选择助手角色"
            className="max-h-[min(15rem,var(--available-height))] overflow-y-auto overscroll-contain"
          >
            {mention.matches.map(({ value, label }, i) => (
              <Button
                key={value}
                id={listId + "-" + i}
                type="button"
                role="option"
                tabIndex={-1}
                variant="ghost"
                aria-selected={i === active}
                className="w-full justify-start aria-selected:bg-accent aria-selected:text-accent-foreground"
                onPointerMove={() => setIndex(i)}
                onClick={() => choose(value)}
              >
                <span className="truncate">{label}</span>
              </Button>
            ))}
          </div>
        </PopoverContent>
      </Popover>
    ),
  };
}
