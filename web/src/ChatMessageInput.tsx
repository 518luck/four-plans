import { Textarea } from "@/components/ui/textarea";
import type { ComponentProps } from "react";

export function ChatMessageInput(props: ComponentProps<"textarea">) {
  return (
    <Textarea
      rows={1}
      {...props}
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
  );
}
