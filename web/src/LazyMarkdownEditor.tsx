import { lazy, type ComponentProps } from "react";
import { DeferredSection, LoadFailure } from "./LazySection";

const loadEditor = () => import("./DiaryMarkdownEditor");
const MarkdownEditor = lazy(loadEditor);

// 只有确认要打开正文后，才让编辑器和数据或弹窗代码并行加载。
export function preloadMarkdownEditor() {
  void loadEditor().catch(() => {});
}

export default function LazyMarkdownEditor(
  props: ComponentProps<typeof MarkdownEditor>,
) {
  return (
    <DeferredSection
      fallback={
        <p className="mascot-diary-status" role="status">
          正在打开编辑器…
        </p>
      }
      failure={<LoadFailure compact />}
    >
      <MarkdownEditor {...props} />
    </DeferredSection>
  );
}
