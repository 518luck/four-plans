import {
  isActiveMcpServer,
  parseMcpConfig,
  type McpConfig,
} from "../../shared/mcpConfig.mts";

// JSON 只负责连接信息，聊天授权和启停状态由服务卡片管理。
export function mcpConnections(config: McpConfig): McpConfig {
  const entries = Object.entries(config.mcpServers).map(([name, server]) => {
    if (!("url" in server)) return [name, server] as const;
    const { allowedTools, enabled, ...connection } = server;
    return [name, connection] as const;
  });
  return { ...config, mcpServers: Object.fromEntries(entries) };
}

export function applyMcpConnections(source: string, current: McpConfig) {
  const next = mcpConnections(parseMcpConfig(source));
  if (JSON.stringify(next) === JSON.stringify(mcpConnections(current)))
    return current;
  for (const [name, server] of Object.entries(next.mcpServers)) {
    const previous = current.mcpServers[name];
    if (!previous || !("url" in server) || !("url" in previous)) continue;
    // 同名服务更换地址、协议或认证信息时，不沿用上一个服务的授权。
    const headers = Object.entries(previous.headers ?? {});
    if (
      server.url !== previous.url ||
      (server.type === "sse") !== (previous.type === "sse") ||
      headers.length !== Object.keys(server.headers ?? {}).length ||
      headers.some(([key, value]) => server.headers?.[key] !== value)
    )
      continue;
    if (previous.allowedTools !== undefined)
      server.allowedTools = previous.allowedTools;
    if (previous.enabled !== undefined) server.enabled = previous.enabled;
  }
  return next;
}

export function mcpDiscoveryBody(config: McpConfig) {
  const active = Object.entries(config.mcpServers).filter(([, server]) =>
    isActiveMcpServer(server),
  );
  if (!active.length) return;
  return JSON.stringify(
    mcpConnections({ mcpServers: Object.fromEntries(active) }),
  );
}
