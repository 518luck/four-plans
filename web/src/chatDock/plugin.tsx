import type { Context } from "@deepseek-ai/cordis";
import type { PropsRenderSlots } from "@deepseek-ai/dsh-client-ui-slots/client";
import type { ChatSlotProps, TabProps } from "../chatPlugins/host";
import Panel from "./Panel";
import { SideThread } from "./SideChat";

function Dock({
  overview,
  files,
  summary,
  messages,
  started,
  renderSlot,
}: ChatSlotProps & PropsRenderSlots<"chat.tab">) {
  if (!overview) return null;
  const { dock } = overview;
  const { layout } = dock.surface;
  if (!layout.expanded && !layout.floats.length) return null;
  return (
    <Panel
      dock={dock}
      editing={files.editing}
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
      onBoardView={overview.onBoardView}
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
