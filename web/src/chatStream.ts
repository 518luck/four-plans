// Only the active reply and its open preview subscribe. Receiving a token should not redraw the sidebar or history.
export function createChatStream() {
  let text = "";
  const listeners = new Set<(value: string) => void>();
  return {
    snapshot: () => text.trimEnd(),
    replace(value: string) {
      text = value.trimStart();
      for (const listener of listeners) listener(text.trimEnd());
    },
    append(delta: string) {
      const first = !text;
      text += first ? delta.trimStart() : delta;
      if (!text) return false;
      // The saved reply is trimmed. Keep whitespace for the next packet,
      // without cancelling the last fade when the server drops a final newline.
      const value = text.trimEnd();
      for (const listener of listeners) listener(value);
      return first;
    },
    subscribe(update: (value: string) => void) {
      listeners.add(update);
      update(text.trimEnd());
      return () => {
        listeners.delete(update);
      };
    },
  };
}

export type ChatReply =
  string | Pick<ReturnType<typeof createChatStream>, "subscribe">;

const graphemes = new Intl.Segmenter();
export const fadeDuration = 320;

export type ReplyFrame = {
  text: string;
  additions: { start: number; time: number }[];
};

export function createReplyPlayback() {
  let target = "";
  let frame: ReplyFrame = { text: "", additions: [] };
  let lastTime = 0;
  let credit = 0;
  let rate = 0;

  return {
    receive(text: string, now: number) {
      if (text === target) return;
      if (frame.text.length === target.length) {
        lastTime = now;
        credit = 1;
      }
      target = text;
      // Small packets advance a character at a time. Drain a burst in about 200 ms.
      rate = Math.max(1 / 24, (target.length - frame.text.length) / 200);
    },
    advance(now: number, immediate = false) {
      if (immediate || !target.startsWith(frame.text)) {
        frame = { text: target, additions: [] };
        return frame;
      }
      const start = frame.text.length;
      credit += Math.max(0, now - lastTime) * rate;
      lastTime = now;
      if (credit < 1 || target.length === start) return frame;
      const remaining = target.slice(start);
      const boundary = graphemes
        .segment(remaining)
        .containing(Math.floor(credit) - 1);
      const count = boundary
        ? boundary.index + boundary.segment.length
        : remaining.length;
      credit = Math.max(0, credit - count);
      frame = {
        text: target.slice(0, start + count),
        additions: [
          ...frame.additions.filter((part) => now - part.time < fadeDuration),
          { start, time: now },
        ],
      };
      return frame;
    },
  };
}
