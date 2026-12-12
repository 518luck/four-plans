ALTER TABLE ai_chat_sessions ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0
  CHECK (pinned IN (0, 1));

DROP INDEX idx_ai_chat_sessions_space_updated;
CREATE INDEX idx_ai_chat_sessions_history
  ON ai_chat_sessions(user_id, space, pinned, updated_at);
