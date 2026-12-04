import { validateMcpConfig, type McpConfig } from "../../shared/mcpConfig.mjs";
import { bad } from "./domain";

type DB = Pick<D1Database, "prepare">;

export async function loadMcpConfig(db: DB): Promise<McpConfig> {
  const value = await db
    .prepare("SELECT value FROM settings WHERE key = 'mcp_config'")
    .first<string>("value");
  return value ? validateMcpConfig(JSON.parse(value)) : { mcpServers: {} };
}

export async function saveMcpConfig(
  db: DB,
  input: Record<string, unknown>,
  stamp: string,
) {
  let config: McpConfig;
  try {
    config = validateMcpConfig(input);
  } catch (error) {
    return bad((error as Error).message);
  }
  await db
    .prepare(
      "INSERT INTO settings(key, value, updated_at) VALUES('mcp_config', ?, ?) " +
        "ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
    )
    .bind(JSON.stringify(config), stamp)
    .run();
  return config;
}
