import { useLayoutEffect, useRef, useState } from "react";
import {
  createReplyPlayback,
  fadeDuration,
  type ChatReply,
  type ReplyFrame,
} from "./chatStream";

export function useChatReply(reply: ChatReply) {
  const playback = useRef<ReturnType<typeof createReplyPlayback> | null>(null);
  const [frame, setFrame] = useState<ReplyFrame | null>(() =>
    typeof reply === "string" ? null : { text: "", additions: [] },
  );

  useLayoutEffect(() => {
    // History renders immediately. A live row keeps its position when done supplies the saved text.
    const saved = typeof reply === "string";
    const player = saved ? playback.current : createReplyPlayback();
    if (!player) return;
    playback.current = player;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    let target = "";
    let animation = 0;
    let cleanup = 0;

    const draw = (now: number) => {
      const next = player.advance(now, reduced.matches || document.hidden);
      setFrame(next);
      if (next.text !== target) animation = requestAnimationFrame(draw);
      else {
        animation = 0;
        if (saved) {
          playback.current = null;
          cleanup = window.setTimeout(() => setFrame(null), fadeDuration);
        }
      }
    };

    const receive = (text: string) => {
      target = text;
      const now = performance.now();
      player.receive(text, now);
      if (reduced.matches || document.hidden) {
        cancelAnimationFrame(animation);
        draw(now);
      } else if (!animation) animation = requestAnimationFrame(draw);
    };

    const unsubscribe = saved ? receive(reply) : reply.subscribe(receive);
    return () => {
      unsubscribe?.();
      cancelAnimationFrame(animation);
      clearTimeout(cleanup);
    };
  }, [reply]);

  const text = frame?.text ?? (typeof reply === "string" ? reply : "");
  return {
    text,
    additions: frame?.additions,
    streaming: typeof reply !== "string" || text !== reply,
  };
}
