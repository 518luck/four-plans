import type { Context } from "@deepseek-ai/cordis";
import type { TabProps } from "../chatPlugins/host";
import { createArtifactResources, type FileResources } from "./resources";

export const filePlugin = {
  name: "chat-files",
  inject: ["slots", "resources"],
  apply(ctx: Context) {
    const { provider, saveArtifact } = createArtifactResources();
    ctx.effect(() => ctx.resources.register(provider));
    ctx.slots.register(
      { name: "chat.tab", id: "files", order: 30 },
      ({
        tab,
        files,
        useResource,
      }: TabProps & Pick<FileResources, "useResource">) =>
        tab.kind === "artifact"
          ? files.renderFile({ useResource, saveArtifact }, tab)
          : null,
    );
    ctx.slots.register(
      { name: "chat.tab.actions", id: "files", order: 30 },
      ({ tab, files }: TabProps) =>
        tab.kind === "artifact" ? files.renderActions(tab) : null,
    );
  },
};
