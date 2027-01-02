import { PreviewCard } from "@base-ui/react/preview-card";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  memo,
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useMessageScroller } from "@/components/ui/message-scroller";
import {
  activeQuestion,
  chatQuestions,
  questionPreview,
} from "./chatQuestions";
import { splitReplyDelivery } from "./chatFiles/artifacts";
import type { ChatReply } from "./chatStream";

function ReplyPreview({ reply }: { reply: ChatReply }) {
  const [live, setLive] = useState("");
  useLayoutEffect(() => {
    if (typeof reply !== "string")
      return reply.subscribe((text) => setLive(questionPreview(text)));
  }, [reply]);
  const saved = typeof reply === "string";
  const excerpt = saved
    ? questionPreview(splitReplyDelivery(reply).body)
    : live;
  return (
    <p className="line-clamp-3" data-empty={!excerpt || undefined}>
      {excerpt || (saved ? "暂无助手正文" : "助手仍在工作")}
    </p>
  );
}

type Props = {
  viewport: RefObject<HTMLDivElement | null>;
  thread: Parameters<typeof chatQuestions>[0];
};

export const ChatTurnNavigator = memo(function ChatTurnNavigator({
  viewport,
  thread,
}: Props) {
  const questions = useMemo(() => chatQuestions(thread), [thread]);
  const [active, setActive] = useState(0);
  const [wide, setWide] = useState(false);
  const [focus, setFocus] = useState<number>();
  const rail = useRef<HTMLDivElement>(null);
  const { scrollToMessage } = useMessageScroller();
  const count = questions.length;
  const enabled = wide && count >= 2;
  const correction = useRef(0);
  const list = useVirtualizer({
    count,
    enabled,
    getScrollElement: () => rail.current,
    estimateSize: () => 10,
    overscan: 6,
  });

  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!pane || count < 2) return;
    const resize = new ResizeObserver(([entry]) =>
      setWide(entry.borderBoxSize[0].inlineSize >= 800),
    );
    resize.observe(pane, { box: "border-box" });
    return () => resize.disconnect();
  }, [viewport, count]);

  useLayoutEffect(() => {
    const pane = viewport.current;
    if (!pane || !enabled) return;
    const rows = pane.querySelectorAll('[data-scroll-anchor="true"]');
    const update = () =>
      setActive(activeQuestion(rows, pane.getBoundingClientRect()));
    const resize = new ResizeObserver(update);
    resize.observe(pane);
    if (pane.firstElementChild) resize.observe(pane.firstElementChild);
    pane.addEventListener("scroll", update);
    update();
    return () => {
      resize.disconnect();
      pane.removeEventListener("scroll", update);
      cancelAnimationFrame(correction.current);
    };
  }, [viewport, enabled, questions]);

  useLayoutEffect(() => {
    if (enabled) list.scrollToIndex(active, { align: "auto" });
  }, [active, enabled, count, list]);

  const jump = useCallback(
    (id: string) => {
      const pane = viewport.current;
      const target = pane?.querySelector(
        `[data-message-id="${CSS.escape(id)}"]`,
      );
      if (!target) return;
      cancelAnimationFrame(correction.current);
      const reduced = window.matchMedia(
        "(prefers-reduced-motion: reduce)",
      ).matches;
      // With content-visibility:auto the row exists before its children have real heights.
      const rendered = () =>
        target.firstElementChild?.checkVisibility({
          contentVisibilityAuto: true,
        });
      if (rendered()) {
        scrollToMessage(id, {
          align: "start",
          behavior: reduced ? "instant" : "smooth",
        });
        return;
      }

      // Revealing adjacent replies can shift the target again on the next frame.
      let frames = 12;
      const reveal = () => {
        scrollToMessage(id, { align: "start", behavior: "instant" });
        const top = target.getBoundingClientRect().top;
        correction.current = requestAnimationFrame(() => {
          if (
            --frames &&
            (!rendered() ||
              Math.abs(target.getBoundingClientRect().top - top) > 1)
          )
            reveal();
        });
      };
      reveal();
    },
    [scrollToMessage, viewport],
  );

  if (count < 2) return null;
  return (
    <nav aria-label="对话问题导航" className="chat-turn-nav">
      <div
        ref={rail}
        className="chat-turn-rail"
        onScroll={() => setFocus(undefined)}
        onPointerLeave={() => setFocus(undefined)}
      >
        <div className="relative" style={{ height: list.getTotalSize() }}>
          {list.getVirtualItems().map(({ index, start }) => {
            const distance =
              focus === undefined ? null : Math.min(3, Math.abs(index - focus));
            return (
              <QuestionButton
                key={index}
                {...questions[index]}
                index={index}
                start={start}
                count={count}
                current={index === active}
                distance={distance}
                setFocus={setFocus}
                jump={jump}
              />
            );
          })}
        </div>
      </div>
    </nav>
  );
});

// ZCode's hover profile, from the focused bar out to its two neighbours.
const bars = [
  { scale: 3, opacity: 1 },
  { scale: 2.55, opacity: 0.86 },
  { scale: 1.875, opacity: 0.72 },
  { scale: 1, opacity: 0.58 },
];

type ButtonProps = ReturnType<typeof chatQuestions>[number] & {
  index: number;
  start: number;
  count: number;
  current: boolean;
  distance: number | null;
  setFocus: (index: number | undefined) => void;
  jump: (id: string) => void;
};

const QuestionButton = memo(function QuestionButton({
  id,
  question,
  reply,
  index,
  start,
  count,
  current,
  distance,
  setFocus,
  jump,
}: ButtonProps) {
  const { scale, opacity } = bars[distance ?? 3];
  const highlight = current && distance === null;
  const running = typeof reply !== "string";
  return (
    <PreviewCard.Root>
      <PreviewCard.Trigger
        render={<button type="button" />}
        delay={120}
        closeDelay={80}
        aria-label={`跳转到第 ${index + 1} 条问题`}
        aria-current={current ? "location" : undefined}
        aria-posinset={index + 1}
        aria-setsize={count}
        className="chat-turn-button"
        style={{ top: start }}
        onFocus={() => setFocus(index)}
        onBlur={() => setFocus(undefined)}
        onPointerEnter={() => setFocus(index)}
        onPointerLeave={() => setFocus(undefined)}
        onClick={() => jump(id)}
      >
        <span aria-hidden="true">
          <span
            className={
              distance === 0 || highlight ? "bg-foreground" : "chat-turn-muted"
            }
            style={{
              opacity: highlight ? 0.9 : Math.max(opacity, running ? 0.72 : 0),
              transform: `scaleX(${scale})`,
            }}
          />
        </span>
      </PreviewCard.Trigger>
      <PreviewCard.Portal>
        <PreviewCard.Positioner
          side="right"
          sideOffset={8}
          align="start"
          className="isolate z-50"
        >
          <PreviewCard.Popup className="chat-turn-preview popup-motion flex flex-col gap-2 rounded-md border border-border bg-popover p-3 text-sm leading-5 text-popover-foreground shadow-lg">
            <p className="line-clamp-2 font-medium">
              {questionPreview(question) || "用户输入"}
            </p>
            <ReplyPreview reply={reply} />
          </PreviewCard.Popup>
        </PreviewCard.Positioner>
      </PreviewCard.Portal>
    </PreviewCard.Root>
  );
});
