import { lazy, type ComponentProps } from "react";
import { DeferredSection, LoadFailure } from "./LazySection";

const DatePicker = lazy(() => import("./DatePicker"));

// 仅用于弹窗和展开后才显示的字段，页面上的常驻日历直接使用 DatePicker。
export default function LazyDatePicker(
  props: ComponentProps<typeof DatePicker>,
) {
  return (
    <DeferredSection
      fallback={<span role="status">正在加载{props.label}…</span>}
      failure={<LoadFailure compact />}
    >
      <DatePicker {...props} />
    </DeferredSection>
  );
}
