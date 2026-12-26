import type { ConnectionHandle } from "@deepseek-ai/dsh-client-connection/client";
import type { Context } from "@deepseek-ai/cordis";
import type { SessionBinding } from "@deepseek-ai/dsh-api-session-controller/client";
import type {} from "@deepseek-ai/dsh-typert-protocol";
import type { RunNotice } from "../../../shared/chatRuns";
import type { UploadHost } from "../chatDock/upload";

declare module "@deepseek-ai/cordis" {
  interface Events {
    "chat/run"(notice: RunNotice): void;
  }
}
declare module "@deepseek-ai/dsh-typert-protocol" {
  interface TypertRemoteEventSelection {
    "chat/run": true;
  }
}

export function connectionOf(ctx: Context) {
  return ctx.get("connection") as ConnectionHandle;
}

// The page, summary, and side threads retain the same Controller session.
// Wait for control to announce a new session. A D1-only chat has no DSH log.
export function watchSession(
  ctx: Context,
  id: string,
  listen: (binding: SessionBinding) => () => void,
) {
  const { sessions } = ctx;
  const key = id as SessionBinding["sessionId"];
  let stop: (() => void) | undefined;
  const open = () => {
    if (!sessions.list.getSnapshot().byId[key]) return;
    off();
    const ref = sessions.retain(key, { source: "chatPage" });
    const unlisten = listen(ref.binding);
    stop = () => {
      unlisten();
      ref.release();
    };
  };
  const off = sessions.list.subscribe(open);
  open();
  return () => {
    off();
    stop?.();
  };
}

export function watchClient(
  host: UploadHost,
  listen: (ctx: Context) => () => void,
) {
  let closed = false;
  let stop: (() => void) | undefined;
  void host.current?.then((ctx) => {
    if (!closed && ctx.get("sessions")) stop = listen(ctx);
  });
  return () => {
    closed = true;
    stop?.();
  };
}

// The directory is already maintained by session/control. Refresh business
// metadata on reconnect and removal, never on token or activity updates.
export function watchRuns(
  ctx: Context,
  refresh: () => void,
  receive: (notice: Exclude<RunNotice, { type: "trajectory" }>) => void,
) {
  const { list } = ctx.sessions;
  let count = list.getSnapshot().ids.length;
  const unlist = list.subscribe(() => {
    const next = list.getSnapshot().ids.length;
    if (next < count) refresh();
    count = next;
  });
  const off = ctx.remote.$on("chat/run", (notice) => {
    if (notice.type !== "trajectory") receive(notice);
  });
  const { generation } = connectionOf(ctx);
  const connected = generation.subscribe(() => {
    if (generation.getSnapshot()) refresh();
  });
  return () => {
    off();
    connected();
    unlist();
  };
}

type Window = ReturnType<SessionBinding["eventSource"]["getSnapshot"]>;

// Durable assistant messages replace their transient chunks atomically.
// Rebuild on a replacement or a settlement. Appends visit only new entries.
export function watchReply(
  binding: SessionBinding,
  requestId: string,
  show: (text: string, live: string) => void,
) {
  const { eventSource } = binding;
  let revision = -1;
  let selected = false;
  let settled = "";
  let live = "";
  let shown = "";
  function sync() {
    const snapshot: Window = eventSource.getSnapshot();
    const change = snapshot.change;
    const append =
      revision >= 0 &&
      revision + 1 === snapshot.revision &&
      change.kind === "append";
    revision = snapshot.revision;
    if (!append) {
      selected = false;
      settled = "";
      live = "";
    }
    for (const { event } of append ? change.entries : snapshot.entries) {
      if (event.type === "turn/start") selected = false;
      if (event.type === "user/message") {
        const { id, source } = event.data;
        selected =
          id === requestId || ("rpcId" in source && source.rpcId === requestId);
      }
      if (!selected) continue;
      if (
        event.type === "assistant/live-chunk" &&
        event.data.chunk.type === "text-delta"
      )
        live += event.data.chunk.text;
      // The durable append may be visible one notification before
      // settle-assistant removes the matching transient rows.
      if (
        event.type === "assistant/message" ||
        event.type === "assistant/attempt"
      )
        live = "";
      if (event.type === "assistant/message")
        for (const block of event.data.message.content)
          if (block.type === "text") settled += block.text;
    }
    const text = settled + live;
    if (text !== shown) {
      shown = text;
      show(text, live);
    }
  }
  const off = eventSource.subscribe(sync);
  sync();
  return off;
}
