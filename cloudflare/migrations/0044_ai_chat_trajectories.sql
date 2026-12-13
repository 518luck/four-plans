CREATE TABLE ai_chat_trajectories (
  id INTEGER PRIMARY KEY,
  session_id TEXT NOT NULL REFERENCES ai_chat_sessions(id) ON DELETE CASCADE,
  run_id TEXT NOT NULL,
  assistant_message_id TEXT UNIQUE REFERENCES ai_chat_messages(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('complete', 'failed', 'interrupted')),
  records_json TEXT NOT NULL CHECK (json_valid(records_json)),
  UNIQUE(session_id, run_id)
);
CREATE INDEX idx_chat_trajectory_history ON ai_chat_trajectories(session_id, started_at);
