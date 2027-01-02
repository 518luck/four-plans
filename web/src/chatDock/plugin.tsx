import type { Context } from "@deepseek-ai/cordis";
import type { PropsRenderSlots } from "@deepseek-ai/dsh-client-ui-slots/client";
import { useEffect, useRef, useState } from "react";
import { useMediaQuery } from "@base-ui/react/unstable-use-media-query";
import type { ChatSlotProps, TabProps } from "../chatPlugins/host";
import Panel from "./Panel";
import { SideThread } from "./SideChat";

// Keep in sync with the dock transition in dock.css.
const MOTION_MS = 220;

function Dock({
  overview,
  files,
  summary,
  messages,
  started,
  renderSlot,
}: ChatSlotProps & PropsRenderSlots<"chat.tab">) {
  const layout = overview?.dock.surface.layout;
  const expanded = !!layout?.expanded;
  const floats = layout?.floats?.length ?? 0;
  const visible = expanded || floats > 0;
  const reduce = useMediaQuery("(prefers-reduced-motion: reduce)", {
    noSsr: true,
  });
  // Keep the panel mounted while it slides out. Collapsed floats stay mounted
  // without the exit animation.
  const [phase, setPhase] = useState<"hidden" | "open" | "closing">(
    visible ? "open" : "hidden",
  );
  const [motion, setMotion] = useState<"enter" | "exit" | null>(null);
  const wasExpanded = useRef(expanded);
  // Keep the header toolbar's dock slot while the panel slides out. The
  // layout reports collapsed before the exit animation finishes, but moving
  // the buttons during the slide would make them overlap the summary entry.
  const overDock = useRef(false);
  if (visible && phase === "open" && overview)
    overDock.current = !!overview.toolbarOverDock;
  if (visible) {
    if (phase !== "open") {
      setPhase("open");
      setMotion(expanded && !reduce ? "enter" : null);
    }
  } else if (phase === "open") {
    if (wasExpanded.current && !reduce) {
      setPhase("closing");
      setMotion("exit");
    } else {
      setPhase("hidden");
      setMotion(null);
    }
  } else if (phase === "closing" && reduce) {
    setPhase("hidden");
    setMotion(null);
  }
  wasExpanded.current = expanded;
  useEffect(() => {
    if (motion !== "enter") return;
    const timer = window.setTimeout(() => {
      setMotion((current) => (current === "enter" ? null : current));
    }, MOTION_MS + 40);
    return () => window.clearTimeout(timer);
  }, [motion]);
  useEffect(() => {
    if (phase !== "closing") return;
    const timer = window.setTimeout(() => {
      setPhase((current) => (current === "closing" ? "hidden" : current));
      setMotion((current) => (current === "exit" ? null : current));
    }, MOTION_MS + 40);
    return () => window.clearTimeout(timer);
  }, [phase]);
  if (!overview || phase === "hidden") return null;
  const { dock } = overview;
  const toolbarSlot =
    !!overview.toolbarOverDock || (phase === "closing" && overDock.current);
  return (
    <Panel
      dock={dock}
      editing={files.editing}
      toolbarSlot={toolbarSlot}
      toolbarHost={overview.dockChrome}
      closing={phase === "closing"}
      motion={motion}
      renderTab={(tab) =>
        renderSlot("chat.tab", {
          tab,
          files,
          overview,
          summary,
          messages,
          started,
        })
      }
    />
  );
}

function SideTab({ tab, overview }: TabProps) {
  if (tab.kind !== "side" || !overview) return null;
  const { sides } = overview;
  const side = sides.items.find((item) => item.id === tab.contentId);
  return side ? (
    <SideThread
      key={side.id}
      side={side}
      sides={sides}
      onReloadBoard={overview.onReloadBoard}
      locate={() => overview.locate(side.cut)}
    />
  ) : null;
}

export const dockPlugin = {
  name: "chat-dock",
  inject: ["slots"],
  apply(ctx: Context) {
    ctx.slots.register(
      {
        name: "chat.panels",
        id: "dock",
        order: 10,
        children: { "chat.tab": { kind: "list", scope: "session" } },
      },
      Dock,
    );
    ctx.slots.register({ name: "chat.tab", id: "side", order: 20 }, SideTab);
  },
};
