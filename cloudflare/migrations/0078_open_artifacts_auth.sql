-- Per portal user Open Artifacts identity state. The Host is a separate app:
-- each portal user gets their own Host user, Host session cookie and Host MCP
-- tokens, all obtained by the Worker and stored encrypted here.
CREATE TABLE open_artifacts_users (
  user_id INTEGER PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  session_cookie TEXT,
  mcp_tokens TEXT,
  updated_at TEXT NOT NULL
);
