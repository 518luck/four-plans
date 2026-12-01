import { useEffect, useRef } from "react";
import ChatMarkdown from "./ChatMarkdown";
import "./mascot-chat.css";

export default function MascotReplyBubble({
  text,
  onDismiss,
}: {
  text: string;
  onDismiss: () => void;
}) {
  const bubble = useRef<HTMLElement>(null);

  useEffect(() => {
    function dismissOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !bubble.current?.contains(event.target)
      )
        onDismiss();
    }
    function dismissOnEscape(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.isComposing) onDismiss();
    }
    document.addEventListener("pointerdown", dismissOutside);
    document.addEventListener("keydown", dismissOnEscape);
    return () => {
      document.removeEventListener("pointerdown", dismissOutside);
      document.removeEventListener("keydown", dismissOnEscape);
    };
  }, [onDismiss]);

  return (
    <aside className="mascot-chat" aria-label="AI 回复" ref={bubble}>
      <div className="mascot-reply-text" tabIndex={0}>
        <ChatMarkdown text={text} />
      </div>
    </aside>
  );
}
