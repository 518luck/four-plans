CREATE TABLE ai_chat_sessions (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL DEFAULT 1,
  title TEXT NOT NULL,
  persona TEXT NOT NULL DEFAULT 'general',
  provider_id TEXT NOT NULL DEFAULT '',
  model TEXT NOT NULL DEFAULT '',
  include_context INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE ai_chat_messages (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK(role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  model TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE INDEX idx_ai_chat_sessions_updated ON ai_chat_sessions(user_id, updated_at DESC);
-- SQLite appends rowid to ordinary indexes automatically.
CREATE INDEX idx_ai_chat_messages_session ON ai_chat_messages(session_id, created_at);
