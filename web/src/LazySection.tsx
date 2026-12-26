import { errorFields, logger } from "../../shared/logger.ts";
import { Component, Suspense, useDeferredValue, type ReactNode } from "react";
import { RotateCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader } from "@/components/ui/empty";
import { BrandMark } from "./PageLoading";

type Props = {
  children: ReactNode;
  fallback: ReactNode;
  failure?: ReactNode;
};

export function LoadFailure({ compact = false }: { compact?: boolean }) {
  const reload = (
    <Button
      type="button"
      variant={compact ? "outline" : "default"}
      size={compact ? "sm" : "lg"}
      onClick={() => window.location.reload()}
    >
      <RotateCw data-icon="inline-start" aria-hidden="true" />
      重新加载页面
    </Button>
  );

  if (compact)
    return (
      <div
        role="alert"
        className="flex flex-wrap items-center justify-between gap-3 py-3"
      >
        <span>这部分内容暂时无法显示。</span>
        {reload}
      </div>
    );

  return (
    <Empty role="alert" className="page-failure gap-6 px-4 py-6">
      <BrandMark />
      <EmptyHeader>
        <EmptyDescription>
          它可能刚更新完，或者网络信号溜号了。
        </EmptyDescription>
      </EmptyHeader>
      {reload}
    </Empty>
  );
}

// Suspense handles pending imports. A rejected lazy import stays rejected
// until reload, so keep navigation available and let the user decide when.
export default class LazySection extends Component<Props> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  componentDidCatch(error: unknown) {
    logger.error({ event: "ui.section_failed", ...errorFields(error) });
  }

  render() {
    const { children, fallback, failure } = this.props;
    if (this.state.failed) return failure ?? <LoadFailure />;
    return <Suspense fallback={fallback}>{children}</Suspense>;
  }
}

// 先显示加载提示，脚本就绪后立即展示内容。仅首次挂载时推迟渲染。
export function DeferredSection({ children, fallback, failure }: Props) {
  const ready = useDeferredValue(true, false);
  return (
    <LazySection fallback={fallback} failure={failure}>
      {ready ? children : fallback}
    </LazySection>
  );
}
