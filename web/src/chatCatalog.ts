import {
  mcpAllowedTools,
  type McpConfig,
  type McpDiscovery,
} from "../../shared/mcpConfig.mts";

export function matchesCatalog(search: string, ...fields: string[]) {
  const query = search.trim().toLowerCase();
  return !query || fields.some((field) => field.toLowerCase().includes(query));
}

export function searchMcpServers(
  config: McpConfig,
  search: string,
  discovery?: McpDiscovery,
) {
  return Object.entries(config.mcpServers).flatMap(([name, server]) => {
    const remote = "url" in server;
    const supported = remote && server.type !== "sse";
    const protocol = supported ? "HTTP" : remote ? "SSE" : "stdio";
    const url = remote ? server.url : "";
    const allowed = supported ? mcpAllowedTools(server) : [];
    const catalog =
      discovery && Object.hasOwn(discovery, name) ? discovery[name] : undefined;
    const serviceMatch = matchesCatalog(
      search,
      name,
      protocol,
      url,
      ...(catalog && !catalog.error ? [] : allowed),
    );
    const matches = serviceMatch
      ? undefined
      : catalog?.tools.filter((tool) =>
          matchesCatalog(
            search,
            tool.name,
            tool.title ?? "",
            tool.description ?? "",
          ),
        );
    if (!serviceMatch && !matches?.length) return [];
    return [{ name, server, protocol, url, allowed, catalog, matches }];
  });
}
