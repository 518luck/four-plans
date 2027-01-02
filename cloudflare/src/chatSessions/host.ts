import { requestIdentity } from "../../../shared/chatRuns";
import { HttpError } from "../domain";
import type { MessageId } from "@deepseek-ai/dsh-llm";
import { installBrowserEvents } from "./browser";
import { installController } from "./controller";
import { forgetWorkspaceSession, installWorkspaces } from "./workspace";
import { installUploads } from "./uploads";
import { installRuntimePlugins } from "../runtimePlugins";
import { getAiChatSession } from "../aiChat";
import {
  installSessionTitleSync,
  installTitleModelPreference,
} from "../chatSessionTitle";
import { Context } from "@deepseek-ai/cordis";
import { installAgents, agentOptions } from "./agents";
import { SessionId, buildSessionHeader } from "@deepseek-ai/dsh-session";
import PersistedSessionData from "@deepseek-ai/dsh-session-data-persisted";
import SessionProjections from "@deepseek-ai/dsh-session-projection";
import SessionStore from "@deepseek-ai/dsh-session-store";
import type {
  AiChatSessionSummary,
  ChatModelBinding,
} from "../../../shared/contracts";
import { installSessionQuery } from "./query";
import { SessionDatabase } from "./persistence";

// One registry per account. Consecutive turns share one writer.
export async function createSessionHost(
  storage: DurableObjectStorage,
  database: D1Database,
  bucket: R2Bucket,
  isFinished: (sessionId: string, requestId: string) => Promise<boolean>,
  now: () => Date,
  waitUntil: (promise: Promise<unknown>) => void,
) {
  const ctx = new Context();
  try {
    const db = new SessionDatabase(ctx, storage);
    await ctx.plugin(PersistedSessionData);
    await ctx.plugin(SessionStore);
    await ctx.plugin(SessionProjections);
    const { refreshProviders, refreshDefaults } = await installAgents(
      ctx,
      database,
    );
    const runtimePlugins = await installRuntimePlugins(ctx, database);
    const titleModel = installTitleModelPreference(ctx);
    const titleSync = installSessionTitleSync(ctx, database, now, waitUntil);
    const { path, workspaceForNewSession } = await installWorkspaces(
      ctx,
      storage,
    );
    const uploads = await installUploads(ctx, storage, bucket);
    const index = await installSessionQuery(ctx, storage);
    await installController(ctx, path);
    const browser = installBrowserEvents(ctx);
    async function setPinned(sessionId: string, pinned: boolean) {
      const id = SessionId(sessionId);
      const registry = ctx.workspaceRegistry;
      if (!pinned) return registry.unpinSession(id);
      // D1 may also contain direct sends without a DSH event log.
      if (registry.archivedSessionIds.includes(id)) return;
      if (ctx.sessions.get(id) || (await db.stat(id)))
        await registry.pinSession(id);
    }
    async function renameTitle(id: string, title: string) {
      const service = ctx.get("sessionTitle");
      if (!service) return;
      const sessionId = SessionId(id);
      let open: Awaited<ReturnType<typeof openSession>> | undefined;
      let session = ctx.sessions.get(sessionId);
      try {
        if (!session) {
          if (!(await db.stat(sessionId))) return;
          const loaded = await getAiChatSession(database, id);
          open = await openSession(loaded.session);
          session = open.session;
        }
        service.rename(session, title);
        await ctx.sessions.flush(session);
      } finally {
        await open?.close();
      }
    }
    // DSH disposal clears the live Inbox. Keep a paused writer attached until
    // a resume, the last removal, or an explicit conversation deletion.
    const parked = new Map<string, Awaited<ReturnType<typeof attachSession>>>();
    async function openSession(
      summary: AiChatSessionSummary,
      signal?: AbortSignal,
    ) {
      const open = parked.get(summary.id);
      if (!open) return attachSession(summary, signal);
      signal?.throwIfAborted();
      parked.delete(summary.id);
      return open;
    }
    async function attachSession(
      summary: AiChatSessionSummary,
      signal?: AbortSignal,
    ) {
      const id = SessionId(summary.id);
      const options = agentOptions(ctx, summary.providerId, summary.model);
      // createFromData preserves the D1 creation timestamp. AgentLoop owns
      // the writable handle from handoff through setup, rollback and disposal.
      const stored = await db.stat(id, { signal });
      const workspace = stored ? undefined : await workspaceForNewSession();
      const handle = !workspace
        ? await ctx.agents.resume({
            resumeSessionId: id,
            // AgentLoop restores interrupted messages before setup. The host
            // has already reconciled abandoned requests against D1. Validate
            // the whole inbox before committing any durable removal.
            async setup(_, { inbox }) {
              // A fork inherits the log up to the selected reply, never
              // the parent's unclaimed follow-ups at that point.
              const remove: MessageId[] = [];
              for (const message of [...inbox.nextTurn, ...inbox.nextStep]) {
                const { id: messageId, source } = message;
                if ("queuedFor" in message) {
                  if (
                    message.queuedFor === id &&
                    !(await isFinished(id, messageId))
                  )
                    continue;
                } else if (
                  source.kind !== "user" ||
                  !(await isFinished(id, requestIdentity(message)))
                )
                  throw new HttpError(
                    409,
                    "会话中有未确认的待处理消息，已暂停发送",
                    "pending_input",
                  );
                remove.push(messageId);
              }
              return {
                commit() {
                  for (const id of remove) inbox.remove(id);
                },
              };
            },
            agentOptions: options,
            signal,
          })
        : await ctx.agents.createFromData(
            await ctx.sessionData.create(
              buildSessionHeader(id, {
                createdAt: Date.parse(summary.createdAt),
                cwd: ctx.workspaceRegistry.environments.mainDirectory(
                  workspace.defaultEnvironmentId,
                ),
              }),
              { signal },
            ),
            { agentOptions: options, signal },
          );
      const { agent } = handle;
      const { session } = agent;
      try {
        // Resume preserves explicit detach/move decisions and never invents
        // a cwd for a historical header.
        await workspace?.attachSession(id);
        if (summary.pinned !== undefined) await setPinned(id, summary.pinned);
      } catch (error) {
        await handle.dispose();
        throw error;
      }
      const open = {
        ctx,
        agent,
        session,
        prepare: uploads.prepare,
        commitOriginals: uploads.commitOriginals,
        async close() {
          try {
            await ctx.sessions.flush(session);
            await storage.sync();
          } finally {
            if (agent.inbox.nextTurn.length) parked.set(id, open);
            else await handle.dispose();
          }
        },
      };
      return open;
    }

    return {
      ctx,
      runtimePlugins,
      uploads,
      notify: browser.notify,
      openSession,
      setPinned,
      renameTitle,
      setTitleModel(binding: ChatModelBinding | undefined | null) {
        titleModel.set(binding);
      },
      settleTitle: titleSync.settle,
      refreshProviders,
      refreshDefaults,
      async remove(id: string) {
        const open = parked.get(id);
        if (open) {
          parked.delete(id);
          open.agent.inbox.clear();
          await open.close();
        }
        storage.transactionSync(() => {
          db.remove(SessionId(id));
          index.remove(id);
          uploads.originals.remove(id);
          uploads.io.removeQueue(id);
          uploads.io.remove(id);
        });
        browser.removed(SessionId(id));
        return forgetWorkspaceSession(ctx, SessionId(id));
      },
      dispose: () => ctx.fiber.dispose(),
    };
  } catch (error) {
    await ctx.fiber.dispose();
    throw error;
  }
}

export type OpenSession = Awaited<
  ReturnType<Awaited<ReturnType<typeof createSessionHost>>["openSession"]>
>;
