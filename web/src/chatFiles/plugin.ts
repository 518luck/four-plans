import { createElement } from "react";
import { SideThread } from "../chatDock/SideChat";
import type { Context } from "@deepseek-ai/cordis";
import type { ChatSlotProps } from "../chatPlugins/host";
import { createArtifactResources, type FileResources } from "./resources";

export const filePlugin = {
  name: "chat-files",
  inject: ["slots", "resources"],
  apply(ctx: Context) {
    const { provider, saveArtifact } = createArtifactResources();
    ctx.effect(() => ctx.resources.register(provider));
    ctx.slots.register(
      { name: "chat.panels", id: "files", order: 10 },
      ({
        files,
        useResource,
        summary,
        overview,
      }: ChatSlotProps & Pick<FileResources, "useResource">) =>
        files.panel({ useResource, saveArtifact }, summary, (id) => {
          const side = overview?.sides.items.find((item) => item.id === id);
          if (!overview || !side) return null;
          return createElement(SideThread, {
            key: id,
            side,
            drafts: overview.sides.drafts,
            refresh: overview.sides.refresh,
            onReloadBoard: overview.onReloadBoard,
            locate: () => overview.locate(side.cut),
          });
        }),
    );
  },
};
