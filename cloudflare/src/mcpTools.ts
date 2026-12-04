import type { AgentTool } from "@earendil-works/pi-agent-core";
import {
  Client,
  StreamableHTTPClientTransport,
} from "@modelcontextprotocol/client";
import type { McpConfig } from "../../shared/mcpConfig.mjs";

const knownWeatherEndpoint = "https://pianam.cn/weather-mcp/mcp";
const discoveryTimeout = 4_000;
const callTimeout = 12_000;
const closeTimeout = 1_000;

export async function connectMcpTools(config: McpConfig, signal?: AbortSignal) {
  const connections = await Promise.all(
    Object.entries(config.mcpServers).map(async ([name, server]) => {
      if (!("url" in server) || server.type === "sse" || signal?.aborted)
        return;
      const url = new URL(server.url);
      const isPublicWeather =
        url.href === knownWeatherEndpoint &&
        !Object.keys(server.headers ?? {}).length;
      const allowedTools = new Set(
        server.allowedTools ?? (isPublicWeather ? ["query_weather"] : []),
      );
      if (!allowedTools.size) return;
      const client = new Client({ name: "four-plans", version: "1.0.0" });
      const transport = new StreamableHTTPClientTransport(url, {
        requestInit: { headers: server.headers, redirect: "manual" },
        fetch: (input, init) => {
          if (init?.method !== "DELETE") return fetch(input, init);
          const timeout = AbortSignal.timeout(closeTimeout);
          return fetch(input, {
            ...init,
            signal: init.signal
              ? AbortSignal.any([timeout, init.signal])
              : timeout,
          });
        },
      });
      const close = () =>
        transport
          .terminateSession()
          .catch(() => {})
          .finally(() => client.close());
      const discoverySignal = AbortSignal.any([
        AbortSignal.timeout(discoveryTimeout),
        ...(signal ? [signal] : []),
      ]);
      try {
        await client.connect(transport, { signal: discoverySignal });
        const { tools } = await client.listTools(undefined, {
          signal: discoverySignal,
        });
        return {
          name,
          client,
          close,
          tools: tools.filter(
            (tool) =>
              allowedTools.has(tool.name) &&
              tool.annotations?.readOnlyHint !== false,
          ),
        };
      } catch {
        await close().catch(() => {});
      }
    }),
  );

  const names = new Set<string>();
  const tools: AgentTool[] = [];
  for (const connection of connections) {
    if (!connection) continue;
    for (const tool of connection.tools) {
      const prefix = `mcp__${connection.name}__${tool.name}`.replace(
        /[^A-Za-z0-9_-]/g,
        "_",
      );
      let name = prefix.slice(0, 64);
      for (let index = 2; names.has(name); index++) {
        const suffix = `_${index}`;
        name = `${prefix.slice(0, 64 - suffix.length)}${suffix}`;
      }
      names.add(name);
      tools.push({
        name,
        label: tool.title ?? tool.name,
        description: tool.description ?? tool.title ?? tool.name,
        parameters: tool.inputSchema,
        execute: async (_id, args, toolSignal) => {
          try {
            const result = await connection.client.callTool(
              { name: tool.name, arguments: args as Record<string, unknown> },
              { signal: toolSignal, timeout: callTimeout },
            );
            const content = result.content.flatMap((item) =>
              item.type === "text" ? [item.text] : [],
            );
            const text =
              content.join("\n") ||
              (result.structuredContent !== undefined
                ? JSON.stringify(result.structuredContent)
                : "");
            return {
              content: [
                {
                  type: "text",
                  text: text.slice(0, 16_000) || "工具未返回文本结果。",
                },
              ],
              details: undefined,
              isError: result.isError,
            };
          } catch {
            throw new Error(`MCP 工具「${tool.name}」暂时无法返回结果。`);
          }
        },
      });
    }
  }
  return {
    tools,
    close: async () => {
      await Promise.allSettled(
        connections.map((connection) => connection?.close()),
      );
    },
  };
}
