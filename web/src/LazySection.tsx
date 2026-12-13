import { Component, Suspense, type ReactNode } from "react";
import { Button } from "@/components/ui/button";

type Props = {
  children: ReactNode;
  fallback: ReactNode;
  failure?: ReactNode;
};

export function LoadFailure() {
  return (
    <div role="alert" className="flex flex-wrap items-center gap-3 py-3">
      <span>这部分内容暂时无法显示，请检查网络后重新加载。</span>
      <Button
        variant="outline"
        size="sm"
        onClick={() => window.location.reload()}
      >
        重新加载页面
      </Button>
    </div>
  );
}

// Suspense handles pending imports. A rejected lazy import stays rejected
// until reload, so keep navigation available and let the user decide when.
export default class LazySection extends Component<Props> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    const { children, fallback, failure } = this.props;
    if (this.state.failed) return failure ?? <LoadFailure />;
    return <Suspense fallback={fallback}>{children}</Suspense>;
  }
}
