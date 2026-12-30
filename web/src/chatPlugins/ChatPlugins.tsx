import { useLayoutEffect, useState } from "react";
import { errorFields, logger } from "../../../shared/logger";
import { dockPlugin } from "../chatDock/plugin";
import { filePlugin } from "../chatFiles/plugin";
import { createChatHost, ChatSurface, type ChatSlotProps } from "./host";

import { summaryPlugin, SummaryScope } from "../chatDock/Summary";
import { docsPlugin } from "../chatDocs/plugin";
import { hostArtifactsPlugin } from "../chatHostArtifacts/plugin";
const plugins = [
  dockPlugin,
  filePlugin,
  summaryPlugin,
  docsPlugin,
  hostArtifactsPlugin,
];

export function ChatPlugins({
  uploadHost,
  sessionId,
  toolbar,
  ...view
}: ChatSlotProps & {
  uploadHost?: import("../chatDock/upload").UploadHost;
  // As in useDock, "" is the unsaved chat. Undefined hides the session UI.
  sessionId?: string;
  toolbar: HTMLElement | null;
}) {
  const [host, setHost] = useState<ReturnType<typeof createChatHost>>();
  const [active, setActive] = useState<string>();
  useLayoutEffect(() => {
    const instance = createChatHost();
    for (const plugin of plugins) instance.ctx.plugin(plugin);
    setHost(instance);
    let disposed = false;
    async function start() {
      try {
        if (window.location?.origin) {
          const client = await import("./sessionClient");
          if (!disposed)
            await client.installSessionClient(
              instance.ctx,
              client.browserTransport(),
            );
        }
        return instance.ctx;
      } catch (error) {
        if (!disposed)
          logger.warn({
            event: "chat.client_load_failed",
            sessionId,
            ...errorFields(error),
          });
        return instance.ctx;
      }
    }
    const ready = start();
    if (uploadHost) uploadHost.current = ready;
    return () => {
      if (uploadHost?.current === ready) uploadHost.current = null;
      disposed = true;
      void instance.dispose();
    };
  }, []);
  useLayoutEffect(() => {
    if (!host) return;
    setActive(sessionId);
    if (sessionId !== undefined) return host.openSession(sessionId);
  }, [host, sessionId]);

  // Don't pass a new conversation's data to the previous session's plugins.
  if (!host || !toolbar || sessionId === undefined || active !== sessionId)
    return null;
  return (
    <SummaryScope
      observe={host.observing.set}
      key={sessionId}
      sessionId={sessionId}
      view={view}
    >
      <ChatSurface value={{ toolbar, view }}>{host.root}</ChatSurface>
    </SummaryScope>
  );
}
