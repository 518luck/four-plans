import { useEffect, useLayoutEffect, useRef } from "react";
import ChatMarkdown from "./ChatMarkdown";
import "./mascot-chat.css";

export default function MascotReplyBubble({
  name,
  text,
  pending,
  onDismiss,
}: {
  name: string;
  text: string;
  pending: boolean;
  onDismiss: () => void;
}) {
  const bubble = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const followReply = useRef(true);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (element && followReply.current)
      element.scrollTop = element.scrollHeight;
  }, [text]);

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
    <aside
      className="mascot-chat"
      aria-label={`${name}的回复`}
      aria-busy={pending}
      ref={bubble}
    >
      <div
        className="mascot-reply-text"
        tabIndex={0}
        ref={viewport}
        onScroll={({ currentTarget }) => {
          followReply.current =
            currentTarget.scrollHeight -
              currentTarget.clientHeight -
              currentTarget.scrollTop <=
            2;
        }}
      >
        <ChatMarkdown text={text} />
      </div>
    </aside>
  );
}
