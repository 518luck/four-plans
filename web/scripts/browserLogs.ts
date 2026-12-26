import type { Plugin } from "vite";
import { openLocalLog, writeLog } from "../../scripts/localLogs.mjs";
import { redactLogText } from "../../shared/logRedaction.ts";

export function browserLogs(directory?: string): Plugin {
  let stream: ReturnType<typeof openLocalLog> | undefined;
  return {
    name: "four-plans-browser-logs",
    apply: "serve",
    configureServer(server) {
      server.ws.on("four-plans:log", (record) => {
        stream ??= openLocalLog(
          "browser",
          directory ? { path: directory } : {},
        );
        writeLog(stream, record, redactLogText);
      });
    },
    async closeServer() {
      const log = stream;
      stream = undefined;
      if (log) await new Promise<void>((resolve) => log.end(resolve));
    },
  };
}
