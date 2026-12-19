import { lazy, type ReactNode } from "react";
import type { DateTime } from "luxon";

async function loadPanel() {
  const { PickerPanel } = await import("@rc-component/picker");
  type Props = {
    children: (Panel: typeof PickerPanel<DateTime>) => ReactNode;
  };
  // 先等待日历，再挂载整个弹层，让定位和初始焦点使用完整的网格。
  function DatePanel({ children }: Props) {
    return children(PickerPanel);
  }
  return { default: DatePanel };
}

export const DatePanel = lazy(loadPanel);

export function preloadDatePanel() {
  void loadPanel().catch(() => {});
}
