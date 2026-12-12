import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  InputGroup,
  InputGroupAddon,
  InputGroupTextarea,
} from "@/components/ui/input-group";
import { Plus } from "lucide-react";
import type { ReactNode, RefObject } from "react";
import { chatScenes } from "./aiChatScenes";
import type { useChatDictation } from "./useChatDictation";

interface Props {
  ref: RefObject<HTMLTextAreaElement | null>;
  id?: string;
  inert?: boolean;
  label: string;
  describedBy?: string;
  placeholder: string;
  value: string;
  readOnly: boolean;
  disabled?: boolean;
  onChange: (text: string) => void;
  dictation: ReturnType<typeof useChatDictation>;
  menu?: ReactNode;
  children: ReactNode;
}

export function ChatMessageInput({
  ref,
  id,
  inert,
  label,
  describedBy,
  placeholder,
  value,
  readOnly,
  disabled = readOnly,
  onChange,
  dictation,
  menu,
  children,
}: Props) {
  return (
    <InputGroup className="chat-controls" id={id} inert={inert}>
      <InputGroupAddon align="inline-start">
        <DropdownMenu modal={false}>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon"
                className="chat-tool"
                aria-label="更多输入选项"
                title="更多输入选项"
                disabled={disabled}
              />
            }
          >
            <Plus aria-hidden="true" />
          </DropdownMenuTrigger>
          <DropdownMenuContent
            side="top"
            className="w-max max-w-[calc(100vw-1.5rem)]"
          >
            {menu}
            <DropdownMenuGroup>
              <DropdownMenuLabel>语音听写</DropdownMenuLabel>
              {dictation.listening ? (
                <DropdownMenuItem onClick={dictation.stop}>
                  结束听写
                </DropdownMenuItem>
              ) : (
                <>
                  <DropdownMenuItem onClick={() => dictation.start("zh-CN")}>
                    中文听写
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => dictation.start("en-US")}>
                    英文听写
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>快捷提问</DropdownMenuLabel>
              {chatScenes.map(({ title, prompt }) => (
                <DropdownMenuItem
                  key={title}
                  disabled={dictation.listening}
                  onClick={() => {
                    onChange(value ? value + "\n" + prompt : prompt);
                    requestAnimationFrame(() =>
                      ref.current?.focus({ preventScroll: true }),
                    );
                  }}
                >
                  {title}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </InputGroupAddon>
      <InputGroupTextarea
        ref={ref}
        rows={1}
        enterKeyHint="send"
        aria-label={label}
        aria-describedby={describedBy}
        placeholder={placeholder}
        value={value}
        readOnly={readOnly}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={(event) => {
          if (
            event.key !== "Enter" ||
            event.shiftKey ||
            event.nativeEvent.isComposing ||
            event.keyCode === 229
          )
            return;
          event.preventDefault();
          event.currentTarget.form?.requestSubmit();
        }}
      />
      <InputGroupAddon align="inline-end">{children}</InputGroupAddon>
    </InputGroup>
  );
}
