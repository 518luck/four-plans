import type {
  SessionBinding,
  SessionReference,
} from "@deepseek-ai/dsh-api-session-controller/client";
import { SessionId } from "@deepseek-ai/dsh-session/types";
import { Context } from "@deepseek-ai/cordis";
import * as resources from "@deepseek-ai/dsh-client-resources/src/client/index.ts";
import { createSnapshotStore } from "@deepseek-ai/dsh-client-store";
import { SlotRegistry } from "@deepseek-ai/dsh-client-ui-renderer/src/client/registry.ts";
import { createSlotRenderer } from "@deepseek-ai/dsh-client-ui-renderer/src/client/scoped-slots.tsx";
import { renderSessionArea } from "@deepseek-ai/dsh-client-ui-session/src/client/session-provider.tsx";
import type {
  HostObservable,
  PropsRenderSlots,
  ScopedStandardSourceBinding,
  StandardSourceBinding,
} from "@deepseek-ai/dsh-client-ui-slots/client";
import { createContext, useContext, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { AiChatMessage } from "../../../shared/contracts";
import type { useChatFiles } from "../chatFiles/ChatFiles";

declare module "@deepseek-ai/dsh-api-session-controller/client" {
  interface SessionReferenceSourceMap {
    chatPage: unknown;
  }
}

export interface ChatSlotProps {
  overview?: import("../chatDock/Summary").Overview;
  summary?: ReactNode;
  messages: readonly AiChatMessage[];
  files: Pick<
    ReturnType<typeof useChatFiles>,
    "renderFile" | "editing" | "show"
  >;
}

export type TabProps = ChatSlotProps & {
  tab: import("@deepseek-ai/dsh-client-ui-dockkit/client").TabRecord;
};

type ChatSlot = { kind: "list"; scope: "session"; owner: ChatSlotProps };

declare module "@deepseek-ai/dsh-client-ui-slots/client" {
  interface SlotMap {
    "chat.toolbar": ChatSlot;
    "chat.panels": ChatSlot;
    "chat.tab": ChatSlot & { owner: TabProps };
    "chat.summary": ChatSlot;
  }
  interface SlotScopeTargetMap {
    session: HostObservable<StandardSourceBinding>;
  }
  interface SessionStandardProps {
    sessionId: string;
    sessionBinding?: SessionBinding;
  }
  interface SessionMaybeStandardProps {
    sessionId: string | undefined;
    sessionBinding?: SessionBinding;
  }
}

export const ChatSurface = createContext<{
  toolbar: HTMLElement;
  view: ChatSlotProps;
} | null>(null);

function ChatFrame({
  SessionProvider,
  renderSlot,
}: PropsRenderSlots<"chat.toolbar" | "chat.panels" | "chat.summary">) {
  const surface = useContext(ChatSurface);
  if (!surface) return null;
  const { toolbar } = surface;
  const view = {
    ...surface.view,
    summary: renderSlot("chat.summary", surface.view),
  };
  return (
    <SessionProvider>
      {createPortal(renderSlot("chat.toolbar", view), toolbar)}
      {renderSlot("chat.panels", view)}
    </SessionProvider>
  );
}

const empty: StandardSourceBinding = {
  key: undefined,
  hooks: {},
  keyedHooks: {},
  props: { sessionId: undefined },
};

export function createChatHost() {
  const ctx = new Context();
  const slots = new SlotRegistry(ctx);
  slots.install(createSlotRenderer());
  ctx.plugin(resources);
  const absent = createSnapshotStore(empty);
  const current = createSnapshotStore(empty);
  slots.installScope("session", {
    current,
    bindingSource: (target) => target ?? absent,
    renderArea: renderSessionArea,
  });
  slots.register(
    {
      name: "root",
      children: {
        "chat.toolbar": { kind: "list", scope: "session" },
        "chat.panels": { kind: "list", scope: "session" },
        "chat.summary": { kind: "list", scope: "session" },
      },
    },
    ChatFrame,
  );

  // Only visible consumers need a second, full DSH event subscription.
  const observing = createSnapshotStore(false);
  function openSession(sessionId: string) {
    const fiber = ctx.plugin({
      name: "chat-session",
      apply(owner: Context) {
        const id = SessionId(sessionId);
        let binding: ScopedStandardSourceBinding = {
          ctx: owner,
          key: sessionId,
          props: { sessionId },
          hooks: {},
          keyedHooks: {},
        };
        slots.bindStoreScope(binding);
        owner.effect(() => {
          current.set(binding);
          return () => {
            if (current.getSnapshot() === binding) current.set(empty);
          };
        });

        // Files and local stores remain usable while the client loads.
        // D1-only conversations don't acquire a writer or a phantom log.
        owner.inject(["sessions"], (scope) => {
          const { sessions } = scope;
          let reference: SessionReference | undefined;
          let off: (() => void) | undefined;
          function sync() {
            const enabled = observing.getSnapshot();
            if (
              enabled &&
              !reference &&
              !sessions.list.getSnapshot().byId[id]
            ) {
              off ??= sessions.list.subscribe(sync);
              return;
            }
            // retain/release synchronously publish directory changes.
            off?.();
            off = undefined;
            if (enabled === !!reference) return;
            if (enabled)
              reference = sessions.retain(id, { source: "chatPage" });
            else {
              reference?.release();
              reference = undefined;
            }
            const previous = binding;
            binding = {
              ...binding,
              props: { sessionId, sessionBinding: reference?.binding },
            };
            if (current.getSnapshot() === previous) current.set(binding);
          }
          const unwatch = observing.subscribe(sync);
          scope.effect(() => () => {
            unwatch();
            off?.();
            reference?.release();
          });
          sync();
        });
      },
    });
    return () => {
      void fiber.dispose();
    };
  }

  const root: ReactNode = slots.renderSlot("root", {});
  return {
    ctx,
    root,
    openSession,
    observing,
    dispose: () => ctx.fiber.dispose(),
  };
}
