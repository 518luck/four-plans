interface McpServerInfo {
  displayName?: string;
  description?: string;
}

export interface RemoteMcpServer extends McpServerInfo {
  type?: "http" | "sse" | "streamable-http";
  url: string;
  headers?: Record<string, string>;
  allowedTools?: string[];
  enabled?: boolean;
  /** OAuth 2.1 PKCE, currently only for the configured Open Artifacts Host. */
  auth?: "oauth";
}

interface LocalMcpServer extends McpServerInfo {
  type?: "stdio";
  command: string;
  args?: string[];
  env?: Record<string, string>;
}

export interface McpConfig {
  $schema?: string;
  mcpServers: Record<string, RemoteMcpServer | LocalMcpServer>;
}

export interface McpToolSummary {
  name: string;
  title?: string;
  description?: string;
  readOnlyHint?: boolean;
}

export type McpDiscovery = Record<
  string,
  {
    tools: McpToolSummary[];
    error?: string;
  }
>;

/** Per-server OAuth state, never containing tokens or authorization codes. */
export interface McpOAuthServerStatus {
  trusted: boolean;
  authorized: boolean;
  reauthRequired: boolean;
  expiresAt?: string;
}

export interface McpOAuthStatusResponse {
  servers: Record<string, McpOAuthServerStatus>;
}

export function isActiveMcpServer(
  server: McpConfig["mcpServers"][string],
): server is RemoteMcpServer {
  return "url" in server && server.type !== "sse" && server.enabled !== false;
}

export const mcpConfigMaxBytes = 64 * 1024;

const publicWeatherEndpoints = new Set([
  "https://pianam.cn/weather-mcp/mcp",
  "https://mcp.pianam.cn/weather-mcp/mcp",
]);

export function mcpAllowedTools(server: RemoteMcpServer): readonly string[] {
  if (server.allowedTools !== undefined) return server.allowedTools;
  if (
    publicWeatherEndpoints.has(new URL(server.url).href) &&
    !Object.keys(server.headers ?? {}).length
  ) {
    return ["weather.query_weather"];
  }
  return [];
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function stringRecord(value: unknown): value is Record<string, string> {
  return (
    isObject(value) &&
    Object.values(value).every((item) => typeof item === "string")
  );
}

function isHttpUrl(value: unknown) {
  if (
    typeof value !== "string" ||
    value !== value.trim() ||
    !/^https?:\/\//i.test(value)
  )
    return false;
  try {
    const url = new URL(value);
    return Boolean(url.hostname && !url.hash && !url.username && !url.password);
  } catch {
    return false;
  }
}

export function validateMcpConfig(value: unknown): McpConfig {
  if (!isObject(value) || !isObject(value.mcpServers))
    throw new Error("顶层需要包含 mcpServers 对象。");
  if (
    Object.keys(value).some((key) => key !== "mcpServers" && key !== "$schema")
  )
    throw new Error("请粘贴包含 mcpServers 的 MCP 配置。");
  if (value.$schema !== undefined && typeof value.$schema !== "string")
    throw new Error("$schema 必须是字符串。");
  for (const [name, server] of Object.entries(value.mcpServers)) {
    if (!/^[a-zA-Z0-9_-]{1,80}$/.test(name))
      throw new Error(
        "服务器名称需使用字母、数字、短横线或下划线，最多 80 个字符。",
      );
    if (!isObject(server))
      throw new Error(`「${name}」的配置必须是 JSON 对象。`);
    if (
      server.displayName !== undefined &&
      (typeof server.displayName !== "string" || !server.displayName.trim())
    )
      throw new Error(`「${name}」的名称不能为空。`);
    if (
      server.description !== undefined &&
      typeof server.description !== "string"
    )
      throw new Error(`「${name}」的描述必须是字符串。`);
    const connectionKeys = Object.keys(server).filter(
      (key) => key !== "displayName" && key !== "description",
    );
    const {
      type,
      url,
      headers,
      command,
      args,
      env,
      allowedTools,
      enabled,
      auth,
    } = server;
    if (type === "stdio" || (type === undefined && command !== undefined)) {
      if (
        typeof command !== "string" ||
        !command.trim() ||
        (args !== undefined &&
          (!Array.isArray(args) ||
            !args.every((arg) => typeof arg === "string"))) ||
        (env !== undefined && !stringRecord(env))
      )
        throw new Error(
          `「${name}」需要 command，args 应为字符串数组，env 应为字符串字典。`,
        );
      if (
        connectionKeys.some(
          (key) => !["type", "command", "args", "env"].includes(key),
        )
      )
        throw new Error(
          `「${name}」的 stdio 配置只支持 type、command、args 和 env。`,
        );
    } else {
      if (
        type !== undefined &&
        type !== "http" &&
        type !== "sse" &&
        type !== "streamable-http"
      )
        throw new Error(
          `「${name}」的 type 需要是 http、sse、streamable-http 或 stdio。`,
        );
      if (!isHttpUrl(url))
        throw new Error(`「${name}」需要有效的 HTTP 或 HTTPS 服务器地址。`);
      if (
        headers !== undefined &&
        (!stringRecord(headers) ||
          Object.entries(headers).some(([key, item]) => {
            try {
              new Headers([[key, item]]);
              return false;
            } catch {
              return true;
            }
          }))
      )
        throw new Error(`「${name}」的 headers 必须是有效的 HTTP 请求头字典。`);
      if (
        allowedTools !== undefined &&
        (!Array.isArray(allowedTools) ||
          !allowedTools.every(
            (name) =>
              typeof name === "string" && name.trim() && name === name.trim(),
          ))
      )
        throw new Error(`「${name}」的 allowedTools 必须是工具名称数组。`);
      if (enabled !== undefined && typeof enabled !== "boolean")
        throw new Error(`「${name}」的 enabled 必须是布尔值。`);
      if (auth !== undefined && auth !== "oauth")
        throw new Error(`「${name}」的 auth 只能是 oauth。`);
      if (auth === "oauth" && headers !== undefined)
        throw new Error(
          `「${name}」使用 OAuth 授权时不能填写静态 headers，请删除 headers 后重试。`,
        );
      if (
        connectionKeys.some(
          (key) =>
            ![
              "type",
              "url",
              "headers",
              "allowedTools",
              "enabled",
              "auth",
            ].includes(key),
        )
      )
        throw new Error(`「${name}」的远程配置字段不受支持。`);
    }
  }
  return value as unknown as McpConfig;
}

export function parseMcpConfig(source: string): McpConfig {
  let config: unknown;
  try {
    config = JSON.parse(source);
  } catch (cause) {
    throw new Error("JSON 格式有误，请检查括号、引号和逗号。", { cause });
  }
  const validated = validateMcpConfig(config);
  if (
    new TextEncoder().encode(JSON.stringify(validated)).length >
    mcpConfigMaxBytes
  )
    throw new Error("MCP 配置不能超过 64 KB。");
  return validated;
}
