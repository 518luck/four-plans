import type { ReactNode } from "react";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";

/**
 * Shared tab label for the chat dock. Tabs have a fixed width, so the full
 * title is shown in a tooltip on hover instead of widening the tab.
 */
export function DockTabLabel({
  title,
  icon,
  menu,
}: {
  title: string;
  icon?: ReactNode;
  menu?: ReactNode;
}) {
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          delay={250}
          render={
            <span className="dock-tab-hit">
              {icon}
              <span className="dock-tab-hit-text">{title}</span>
            </span>
          }
        />
        <TooltipContent
          side="bottom"
          sideOffset={6}
          className="max-w-[min(20rem,calc(100vw-2rem))] break-words"
        >
          {title}
        </TooltipContent>
      </Tooltip>
      {menu}
    </>
  );
}
