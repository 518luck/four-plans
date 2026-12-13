import LazySection from "./LazySection";
import {
  lazy,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import {
  AnimatePresence,
  motion,
  useIsPresent,
  useReducedMotion,
} from "motion/react";
import type { ChatReply } from "./chatStream";
import { useChatReply } from "./useChatReply";
import "./mascot-chat.css";

const ChatMarkdown = lazy(() => import("./ChatMarkdown"));

export function MascotReplyPortal({
  anchor,
  children,
}: {
  anchor: HTMLElement | null;
  children: ReactNode;
}) {
  return (
    anchor &&
    createPortal(<AnimatePresence>{children}</AnimatePresence>, anchor)
  );
}

export default function MascotReplyBubble({
  name,
  text,
  pending,
  onDismiss,
  keepOpenWithin,
  children,
  speechError,
  opening = false,
}: {
  speechError?: string;
  opening?: boolean;
  name: string;
  text: ChatReply;
  pending: boolean;
  onDismiss: () => void;
  keepOpenWithin?: RefObject<HTMLElement | null>;
  children?: ReactNode;
}) {
  const bubble = useRef<HTMLElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const followReply = useRef(true);
  const interactive = Boolean(children);
  const present = useIsPresent();
  const reduced = useReducedMotion();
  const frame = useChatReply(text);

  useEffect(() => {
    if (interactive && !opening)
      viewport.current?.focus({ preventScroll: true });
  }, [interactive, opening]);

  useLayoutEffect(() => {
    const element = viewport.current;
    if (element && !interactive && followReply.current)
      element.scrollTop = element.scrollHeight;
  }, [frame.text, interactive]);

  useEffect(() => {
    if (!present) return;
    function dismissOutside(event: PointerEvent) {
      if (
        event.target instanceof Node &&
        !bubble.current?.contains(event.target) &&
        !keepOpenWithin?.current?.contains(event.target)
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
  }, [onDismiss, keepOpenWithin, present]);

  return (
    <motion.aside
      className="mascot-chat"
      initial={reduced ? false : { opacity: 0, scale: 0.94 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{
        type: "tween",
        duration: reduced ? 0 : 0.2,
        ease: "easeOut",
      }}
      exit={{
        opacity: 0,
        scale: 0.94,
        transition: {
          type: "tween",
          duration: reduced ? 0 : 0.14,
          ease: "easeIn",
        },
      }}
      inert={!present}
      aria-label={opening ? `${name}想聊聊` : `${name}的回复`}
      role={interactive ? "dialog" : undefined}
      aria-live={opening ? "polite" : undefined}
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
        {opening ? (
          frame.text
        ) : (
          <LazySection fallback={frame.text} failure={frame.text}>
            <ChatMarkdown {...frame} />
          </LazySection>
        )}
        {speechError && <small role="status">{speechError}</small>}
        {children}
      </div>
    </motion.aside>
  );
}
