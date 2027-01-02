import { Component, type ErrorInfo, type ReactNode } from "react";
import { errorFields, logger, redactLogText } from "../../shared/logger.ts";
import { LoadFailure } from "./LazySection";

type Props = { children: ReactNode };
type State = { failed: boolean };

export default class RootErrorBoundary extends Component<Props, State> {
  state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidCatch(error: unknown, info: ErrorInfo) {
    logger.error({
      event: "ui.root_failed",
      ...(info.componentStack && {
        componentStack: redactLogText(info.componentStack.slice(0, 8_000)),
      }),
      ...errorFields(error),
    });
  }

  render() {
    if (this.state.failed)
      return (
        <div className="loading-page">
          <LoadFailure />
        </div>
      );
    return this.props.children;
  }
}
