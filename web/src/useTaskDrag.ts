import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { BUCKET_ORDER, type Bucket, type Task } from "../../shared/contracts";

function dropTarget(x: number, y: number, source: Bucket) {
  const target = document
    .elementFromPoint(x, y)
    ?.closest<HTMLElement>("[data-plan-bucket]")?.dataset.planBucket;
  return (
    BUCKET_ORDER.find((bucket) => bucket === target && bucket !== source) ??
    null
  );
}

export function useTaskDrag(
  desktopScrollPane: () => HTMLElement | null,
  onDrop: (task: Task, bucket: Bucket, date: string) => void,
) {
  const pointerDragRef = useRef<{
    task: Task;
    sourceBucket: Bucket;
    pointerId: number;
    startX: number;
    startY: number;
    anchor: string;
    active: boolean;
  } | null>(null);
  const dragPositionRef = useRef({ x: 0, y: 0 });
  const dragPreview = useRef<HTMLDivElement>(null);
  const [activeDrag, setActiveDrag] = useState<{
    task: Task;
    sourceBucket: Bucket;
  } | null>(null);
  const [dropBucket, setDropBucket] = useState<Bucket | null>(null);
  const isDragging = useCallback(() => !!pointerDragRef.current?.active, []);

  function endDrag() {
    pointerDragRef.current = null;
    setActiveDrag(null);
    setDropBucket(null);
  }

  function startDrag(
    event: PointerEvent<HTMLDivElement>,
    task: Task,
    bucket: Bucket,
    anchor: string,
  ) {
    const target = event.target as HTMLElement;
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      !event.currentTarget.contains(target) ||
      target.closest('button, input, textarea, select, a, [role="checkbox"]') ||
      (event.pointerType !== "mouse" && !target.closest(".task-grip"))
    )
      return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    pointerDragRef.current = {
      task,
      sourceBucket: bucket,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      anchor,
      active: false,
    };
  }

  function moveDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    if (
      !drag.active &&
      Math.hypot(event.clientX - drag.startX, event.clientY - drag.startY) < 6
    )
      return;
    event.preventDefault();
    if (!drag.active) {
      drag.active = true;
      setActiveDrag(drag);
    }
    dragPositionRef.current = { x: event.clientX, y: event.clientY };
  }

  function finishDrag(event: PointerEvent<HTMLDivElement>) {
    const drag = pointerDragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    endDrag();
    if (!drag.active) return;
    const target = dropTarget(event.clientX, event.clientY, drag.sourceBucket);
    if (target) onDrop(drag.task, target, drag.anchor);
  }

  useLayoutEffect(() => {
    if (!activeDrag) return;
    let frame: number;
    const cancel = (event: KeyboardEvent) => {
      if (event.key === "Escape") endDrag();
    };
    window.addEventListener("keydown", cancel);
    window.addEventListener("blur", endDrag);
    let lastPosition: typeof dragPositionRef.current | undefined;
    const scroll = () => {
      const { x, y } = dragPositionRef.current;
      const moved = lastPosition !== dragPositionRef.current;
      lastPosition = dragPositionRef.current;
      const pane = desktopScrollPane();
      const bounds = pane?.getBoundingClientRect();
      const top = bounds?.top ?? 0;
      const bottom = bounds?.bottom ?? window.innerHeight;
      const amount = y < top + 70 ? -10 : y > bottom - 70 ? 10 : 0;
      if (amount) (pane ?? window).scrollBy(0, amount);
      if (amount || moved)
        setDropBucket(dropTarget(x, y, activeDrag.sourceBucket));
      if (moved && dragPreview.current) {
        const left = Math.min(x + 14, Math.max(8, window.innerWidth - 296));
        const top = Math.min(y + 14, Math.max(8, window.innerHeight - 60));
        dragPreview.current.style.transform = `translate3d(${left}px,${top}px,0)`;
      }
      frame = requestAnimationFrame(scroll);
    };
    scroll();
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", cancel);
      window.removeEventListener("blur", endDrag);
    };
  }, [activeDrag]);

  return {
    activeDrag,
    dropBucket,
    dragPreview,
    isDragging,
    startDrag,
    moveDrag,
    finishDrag,
    endDrag,
  };
}
