import type { ReactNode } from "react";

export default function WorkspaceContent({
  children,
  hidden,
}: {
  children: ReactNode;
  hidden?: boolean;
}) {
  return (
    <div className="workspace-content" hidden={hidden}>
      {children}
    </div>
  );
}
