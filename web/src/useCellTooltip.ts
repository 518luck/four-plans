import { useOpenChangeComplete } from "@base-ui/react/internals/useOpenChangeComplete";
import { useTransitionStatus } from "@base-ui/react/internals/useTransitionStatus";
import { useCallback, useRef, useState } from "react";

// 网格自己计算提示位置，沿用 Base UI 的开合状态，淡出结束后再移除内容。
export function useCellTooltip<T>() {
  const [tooltip, setTooltip] = useState<T | null>(null);
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, setMounted, transitionStatus } = useTransitionStatus(open);

  useOpenChangeComplete({
    ref,
    open,
    enabled: mounted && !open,
    onComplete: () => setMounted(false),
  });

  const show = useCallback((value: T | null) => {
    if (value !== null) setTooltip(value);
    setOpen(value !== null);
  }, []);

  return {
    tooltip: mounted ? tooltip : null,
    setTooltip: show,
    open,
    tooltipProps: {
      ref,
      "data-side": "top",
      "data-starting-style": transitionStatus === "starting" || undefined,
      "data-ending-style": transitionStatus === "ending" || undefined,
    },
  };
}
