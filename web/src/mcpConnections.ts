import {
  isActiveMcpServer,
  parseMcpConfig,
  type McpConfig,
  type McpDiscovery,
} from "../../shared/mcpConfig.mts";

type McpServer = McpConfig["mcpServers"][string];

// 连接 JSON 和工具发现请求不包含显示信息、授权或启停状态。
export function mcpConnections(
  config: McpConfig,
  serverName?: string,
): McpConfig {
  if (serverName)
    config = { mcpServers: { [serverName]: config.mcpServers[serverName] } };
  const entries = Object.entries(config.mcpServers).map(
    ([name, { displayName, description, ...server }]) => {
      if (!("url" in server)) return [name, server] as const;
      const { allowedTools, enabled, ...connection } = server;
      return [name, connection] as const;
    },
  );
  return { ...config, mcpServers: Object.fromEntries(entries) };
}

export function sameMcpConnection(previous: McpServer, server: McpServer) {
  if (!("url" in previous) || !("url" in server)) return false;
  const headers = Object.entries(previous.headers ?? {});
  return (
    server.url === previous.url &&
    (server.type === "sse") === (previous.type === "sse") &&
    (server.auth ?? "") === (previous.auth ?? "") &&
    headers.length === Object.keys(server.headers ?? {}).length &&
    headers.every(([key, value]) => server.headers?.[key] === value)
  );
}

export function parseMcpServerDraft(
  source: string,
  current: McpConfig,
  name?: string,
) {
  if (name) {
    const next = applyMcpConnections(source, current, name);
    return { name, server: next.mcpServers[name] };
  }
  const next = mcpConnections(parseMcpConfig(source));
  const entries = Object.entries(next.mcpServers);
  if (entries.length !== 1 || next.$schema !== undefined)
    throw new Error(
      "请在 mcpServers 中填写一个服务。多个服务请用「批量编辑」。",
    );
  const [key, server] = entries[0];
  if (Object.hasOwn(current.mcpServers, key))
    throw new Error(
      `服务标识「${key}」已存在，请更换标识或点击已有服务卡片编辑。`,
    );
  return { name: key, server };
}

export function applyMcpConnections(
  source: string,
  current: McpConfig,
  serverName?: string,
) {
  const next = mcpConnections(parseMcpConfig(source));
  if (
    serverName &&
    (Object.keys(next.mcpServers).length !== 1 ||
      !Object.hasOwn(next.mcpServers, serverName) ||
      next.$schema !== undefined)
  )
    throw new Error(
      `这里只能编辑「${serverName}」的连接。修改服务标识请用「批量编辑」。`,
    );
  if (
    JSON.stringify(next) === JSON.stringify(mcpConnections(current, serverName))
  )
    return current;
  for (const [name, server] of Object.entries(next.mcpServers)) {
    const previous = current.mcpServers[name];
    if (!previous) continue;
    if (previous.displayName) server.displayName = previous.displayName;
    if (previous.description) server.description = previous.description;
    if (!("url" in server) || !("url" in previous)) continue;
    if (serverName && previous.enabled === false) server.enabled = false;
    // 同名服务更换地址、协议或认证信息时，不沿用上一个服务的授权。
    if (!sameMcpConnection(previous, server)) continue;
    if (previous.allowedTools !== undefined)
      server.allowedTools = previous.allowedTools;
    if (previous.enabled !== undefined) server.enabled = previous.enabled;
  }
  if (!serverName) return next;
  return {
    ...current,
    mcpServers: { ...current.mcpServers, ...next.mcpServers },
  };
}

export function pendingMcpConnections(
  config: McpConfig,
  catalog: McpDiscovery,
) {
  const active = Object.entries(config.mcpServers).filter(
    ([name, server]) =>
      isActiveMcpServer(server) && !Object.hasOwn(catalog, name),
  );
  if (!active.length) return;
  return mcpConnections({ mcpServers: Object.fromEntries(active) });
}
