CREATE TABLE mascot_notes (
  note_key TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX idx_tasks_diary_completions
  ON tasks(user_id, completed_at)
  WHERE done = 1 AND deleted_at IS NULL AND completion_date_estimated = 0;

CREATE INDEX idx_ai_chat_user_turns_by_date
  ON ai_chat_messages(created_at, session_id)
  WHERE role = 'user';
