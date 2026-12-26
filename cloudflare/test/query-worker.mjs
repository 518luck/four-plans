// Test-only access to the real chat host without publishing raw DSH
// events or an extra RPC method on the application Worker.
import worker, {
  ChatRuns as ChatHost,
} from "../.wrangler/test-worker/index.js";
export default worker;

export class ChatRuns extends ChatHost {
  async fetch(request) {
    const url = new URL(request.url);
    if (url.pathname === "/receipt-keys")
      return Response.json(
        Array.from(
          this.ctx.storage.kv.list({ prefix: "chat:" }),
          ([key]) => key,
        ),
      );
    if (url.pathname === "/follow") {
      const { ctx } = await this.sessions();
      const sessionId = url.searchParams.get("id");
      const transport = {
        namespace: "session",
        peer: ctx.connection.browserPeer,
      };
      const args = { request: { sessionId } };
      if (request.method === "DELETE")
        return Response.json(
          await ctx.typertGateway.invoke({
            ...transport,
            method: "cancel",
            args,
          }),
        );
      const state = await ctx.typertGateway.invoke({
        ...transport,
        method: "state",
        args,
      });
      const frames = await ctx.typertGateway.stream({
        ...transport,
        method: "follow",
        args: {
          request: {
            address: { kind: "session", sessionId },
            assistantStream: true,
          },
        },
      });
      for await (const frame of frames) return Response.json({ state, frame });
      throw new Error("缺少会话快照");
    }
    if (url.pathname === "/workspace") {
      const { ctx } = await this.sessions();
      const registry = ctx.workspaceRegistry;
      const id = url.searchParams.get("id");
      let refused;
      if (request.method === "POST") {
        try {
          await registry.archiveSession(id, {
            stopActivity: url.searchParams.has("stop"),
          });
        } catch (error) {
          refused = error.activity ?? error.message;
        }
      }
      const [workspace] = registry.list();
      return Response.json({
        id: workspace.id,
        status: await workspace.status(),
        members: workspace.sessionIds,
        pinned: registry.pinnedSessionIds,
        archived: registry.archivedSessionIds,
        refused,
      });
    }
    if (url.pathname === "/llm") {
      const host = await this.sessions();
      const stored = await this.env.DB.prepare(
        "SELECT value FROM settings WHERE key='llm_providers'",
      ).first("value");
      await host.refreshProviders(stored ? JSON.parse(stored) : []);
      const { ctx } = host;
      const { provider, model, action, reasoningEffort, tools } =
        await request.json();
      if (action === "controller") {
        const invoke = (method, request) =>
          ctx.typertGateway.invoke({
            peer: ctx.connection.browserPeer,
            namespace: "session",
            method,
            args: { request },
          });
        const workspaceId = ctx.workspaceRegistry.list()[0].id;
        const { sessionId } = await invoke("create", { workspaceId });
        await invoke("selectModel", { sessionId, provider, model });
        const message = {
          sessionId,
          requestId: "question",
          mode: "queue",
          content: [{ type: "text", text: "原生消息" }],
        };
        await invoke("prompt", message);
        const result = await invoke("wait", { sessionId, timeoutMs: 3000 });
        await invoke("prompt", message);
        const replay = await invoke("wait", { sessionId, timeoutMs: 3000 });
        const { sessionId: child } = await invoke("fork", {
          sessionId,
          origin: "side",
        });
        const { items } = await ctx.typertGateway.invoke({
          peer: ctx.connection.browserPeer,
          namespace: "session",
          method: "list",
          args: { _request: {} },
        });
        const matches = await invoke("search", { query: "原生消息" });
        return Response.json({
          matches: matches.items.map((item) => item.sessionId),
          reason: result.reason,
          content: result.output.records[0]?.event.data.message.content,
          cursor: result.state.cursor,
          replay: replay.state.cursor,
          parent: items.find((item) => item.sessionId === child)
            ?.parentSessionId,
          sessionId,
        });
      }
      if (action === "native") {
        const id = "native";
        const open = await host.openSession({
          id,
          createdAt: new Date().toISOString(),
          providerId: provider,
          model,
        });
        try {
          open.agent.followup({
            id: "msg",
            role: "user",
            source: { kind: "user" },
            content: [{ type: "text", text: "原生消息" }],
          });
          await open.agent.whenIdle();
        } finally {
          await open.close();
        }
        const { events } = await ctx.sessionQuery.readSession(id);
        return Response.json({
          reason: events.find((e) => e.type === "turn/end")?.data.reason,
          content: events.find((e) => e.type === "assistant/message")?.data
            .message.content,
        });
      }
      const llm = ctx.llm;
      if (!provider) return Response.json(llm.listProviders());
      if (action === "models")
        return Response.json({
          models: await llm.listModels(provider),
          info: await llm.resolveModelInfo(provider, model),
        });
      const controller = new AbortController();
      try {
        const call = await llm.prepareCall(
          { provider, model, ...(reasoningEffort && { reasoningEffort }) },
          controller.signal,
        );
        const messages = [
          { role: "user", content: [{ type: "text", text: "测试一下" }] },
        ];
        const options = {
          ...call.config,
          messages,
          tools,
          signal: controller.signal,
        };
        const chunks = [];
        for await (const chunk of call.stream(options)) {
          chunks.push(chunk);
          if (action === "abort" && chunk.type === "text-delta")
            controller.abort();
        }
        return Response.json({ config: call.config, chunks });
      } catch (error) {
        return Response.json({ code: error.code, message: error.message });
      }
    }
    if (url.pathname === "/agent") {
      const { ctx } = await this.sessions();
      const agent = ctx.agents.get(url.searchParams.get("id"));
      const selections = request.method === "POST" ? await request.json() : [];
      const saves = await Promise.allSettled(
        selections.map((next) => ctx.agentDefaultModel.saveSelection(next)),
      );
      if (request.method === "DELETE") agent?.cancel({ kind: "user" });
      return Response.json({
        defaults: ctx.agentDefaultModel.currentSelection(),
        saves: saves.map((result) => result.status),
        agent: agent
          ? {
              status: agent.status,
              model: agent.model.current(),
              same: agent.session === ctx.sessions.get(agent.id),
            }
          : null,
      });
    }
    if (url.pathname === "/attachment") {
      const { ctx } = await this.sessions();
      const session = await ctx.sessionQuery.readSession(
        url.searchParams.get("id"),
      );
      const blocks = session.events.find((e) => e.type === "user/message").data
        .content;
      const chunks = [];
      for await (const part of ctx.attachments.readFileStream(
        blocks[1].attachment,
      ))
        chunks.push(...part);
      const scaled = await ctx.attachments.readImageRequest(
        blocks[2].attachment,
        { width: 2, height: 2, maxImageBytes: 8192, imageTargetBytes: 4096 },
      );
      return Response.json({
        text: new TextDecoder().decode(new Uint8Array(chunks)),
        width: scaled.width,
        type: scaled.mediaType,
      });
    }
    if (url.pathname !== "/query") return super.fetch(request);
    const sessionId = url.searchParams.get("id");
    const query = url.searchParams.get("q");
    const { ctx } = await this.sessions();
    const service = ctx.sessionQuery;
    const observation = await service.observeSession(sessionId);
    try {
      const sessions = await service.searchSessions({ query });
      const events = await service.searchEvents({ sessionId, query });
      return Response.json({
        source: observation.source,
        sessions: sessions.items,
        events: events.items,
      });
    } finally {
      observation[Symbol.dispose]();
    }
  }
}
