import type { Context } from "@deepseek-ai/cordis";
import type { PropsRenderSlots } from "@deepseek-ai/dsh-client-ui-slots/client";
import type { ChatSlotProps, TabProps } from "../chatPlugins/host";
import Panel from "./Panel";
import { SideThread } from "./SideChat";

function Dock({
  overview,
  summary,
  renderSlot,
  ...slotProps
}: ChatSlotProps & PropsRenderSlots<"chat.tab" | "chat.tab.actions">) {
  const layout = overview?.dock.surface.layout;
  const expanded = !!layout?.expanded;
  const floats = layout?.floats?.length ?? 0;
  if (!overview || (!expanded && floats === 0 && !overview.dockClosing))
    return null;
  const { dock } = overview;
  return (
    <Panel
      dock={dock}
      editing={slotProps.files.editing}
      closing={!!overview.dockClosing}
      renderTab={(tab) =>
        renderSlot("chat.tab", {
          tab,
          ...slotProps,
          overview,
          summary,
        })
      }
      renderActions={(tab) =>
        renderSlot("chat.tab.actions", {
          tab,
          ...slotProps,
          overview,
          summary,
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
        children: {
          "chat.tab": { kind: "list", scope: "session" },
          "chat.tab.actions": { kind: "list", scope: "session" },
        },
      },
      Dock,
    );
    ctx.slots.register({ name: "chat.tab", id: "side", order: 20 }, SideTab);
  },
};
