import {
  mcpAllowedTools,
  type McpConfig,
  type McpDiscovery,
  type McpToolSummary,
} from "../../shared/mcpConfig.mts";

export function matchesCatalog(search: string, ...fields: string[]) {
  const query = search.trim().toLowerCase();
  return !query || fields.some((field) => field.toLowerCase().includes(query));
}

export function filterMcpTools(tools: McpToolSummary[], search: string) {
  return tools.filter((tool) =>
    matchesCatalog(search, tool.name, tool.title ?? "", tool.description ?? ""),
  );
}

export function searchMcpServers(
  config: McpConfig,
  search: string,
  discovery?: McpDiscovery,
  discoveryError?: string,
) {
  return Object.entries(config.mcpServers).flatMap(([name, server]) => {
    const remote = "url" in server;
    const supported = remote && server.type !== "sse";
    const protocol = supported ? "HTTP" : remote ? "SSE" : "stdio";
    const url = remote ? server.url : "";
    const allowed = supported ? mcpAllowedTools(server) : [];
    const catalog = discoveryError
      ? { tools: [], error: discoveryError }
      : discovery && Object.hasOwn(discovery, name)
        ? discovery[name]
        : undefined;
    const serviceMatch = matchesCatalog(
      search,
      name,
      protocol,
      url,
      ...(catalog && !catalog.error ? [] : allowed),
    );
    const matches =
      !serviceMatch && catalog
        ? filterMcpTools(catalog.tools, search)
        : undefined;
    if (!serviceMatch && !matches?.length) return [];
    return [{ name, server, protocol, url, allowed, catalog, matches }];
  });
}

export type McpCatalogEntry = ReturnType<typeof searchMcpServers>[number];
