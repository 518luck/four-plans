-- OAuth 2.1 PKCE credentials for MCP servers, one connection per user and
-- server name. Tokens and PKCE verifiers are encrypted with WebCrypto before
-- they reach D1; this table is never returned by the MCP settings API.
CREATE TABLE mcp_oauth_credentials (
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_name TEXT NOT NULL,
  issuer TEXT NOT NULL DEFAULT '',
  public_origin TEXT NOT NULL,
  internal_origin TEXT NOT NULL,
  resource TEXT NOT NULL DEFAULT '',
  client_json TEXT NOT NULL DEFAULT '',
  discovery_json TEXT NOT NULL DEFAULT '',
  tokens_enc TEXT NOT NULL DEFAULT '',
  needs_reauth INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (user_id, server_name)
);

-- A one-time authorization flow, bound to the signed-in user, server and
-- portal origin. Only the SHA-256 of the state parameter is stored.
CREATE TABLE mcp_oauth_states (
  state_hash TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  server_name TEXT NOT NULL,
  public_origin TEXT NOT NULL,
  internal_origin TEXT NOT NULL,
  return_to TEXT NOT NULL,
  code_verifier_enc TEXT NOT NULL DEFAULT '',
  discovery_json TEXT NOT NULL DEFAULT '',
  client_json TEXT NOT NULL DEFAULT '',
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX mcp_oauth_states_expiry ON mcp_oauth_states(expires_at);
