import { mcpAllowedTools, type McpConfig } from "../../shared/mcpConfig.mts";

export function matchesCatalog(search: string, ...fields: string[]) {
  const query = search.trim().toLowerCase();
  return !query || fields.some((field) => field.toLowerCase().includes(query));
}

export function searchMcpServers(config: McpConfig, search: string) {
  return Object.entries(config.mcpServers)
    .map(([name, server]) => {
      const remote = "url" in server;
      const supported = remote && server.type !== "sse";
      return {
        name,
        server,
        protocol: supported ? "HTTP" : remote ? "SSE" : "stdio",
        url: remote ? server.url : "",
        allowed: supported ? mcpAllowedTools(server) : [],
      };
    })
    .filter(({ name, protocol, url, allowed }) =>
      matchesCatalog(search, name, protocol, url, ...allowed),
    );
}
