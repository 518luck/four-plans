import type { LucideIcon } from "lucide-react";
import type { HTMLAttributes, ReactNode } from "react";
import { Button } from "@/components/ui/button";
import SidebarActivePill from "./SidebarActivePill";

export default function SidebarTopAction({
  icon: Icon,
  children,
  onClick,
  disabled,
  current,
  trailing,
  ...row
}: Pick<
  HTMLAttributes<HTMLDivElement>,
  "onDragOver" | "onDragLeave" | "onDrop"
> & {
  icon: LucideIcon;
  children: string;
  onClick: () => void;
  disabled?: boolean;
  current?: boolean;
  trailing?: ReactNode;
}) {
  return (
    <div {...row} className="sidebar-top-action">
      {current && <SidebarActivePill />}
      <Button
        type="button"
        variant="ghost"
        className="sidebar-top-button"
        aria-current={current ? "page" : undefined}
        disabled={disabled}
        onClick={onClick}
      >
        <Icon data-icon="inline-start" aria-hidden="true" />
        {children}
      </Button>
      {trailing}
    </div>
  );
}
