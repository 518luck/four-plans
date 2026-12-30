-- Chat sessions and editable Open Artifacts Host artifacts (slides, design, sheets).
-- D1 keeps only ownership, the session, type, Host artifact id and display metadata;
-- the editable files stay in the Host.
CREATE TABLE ai_chat_host_artifacts (
  artifact_id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL DEFAULT 1,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX chat_host_artifacts_by_session
  ON ai_chat_host_artifacts(user_id, session_id, type, updated_at DESC);
