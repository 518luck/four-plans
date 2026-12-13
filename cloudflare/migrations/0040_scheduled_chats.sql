CREATE TABLE scheduled_chats (
  id TEXT PRIMARY KEY,
  config TEXT NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('active', 'paused', 'completed')),
  next_run_at TEXT,
  session_id TEXT REFERENCES ai_chat_sessions(id) ON DELETE SET NULL
);

CREATE INDEX idx_scheduled_chats_due ON scheduled_chats(next_run_at);

-- Only the chat owns the reply. Deleting it leaves the run's time and status.
CREATE TABLE scheduled_chat_runs (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES scheduled_chats(id) ON DELETE CASCADE,
  started_at TEXT NOT NULL,
  scheduled_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('running', 'succeeded', 'failed')),
  model TEXT NOT NULL,
  reasoning_effort TEXT,
  message_id TEXT REFERENCES ai_chat_messages(id) ON DELETE SET NULL,
  error TEXT,
  notify INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_scheduled_chat_history ON scheduled_chat_runs(task_id);
CREATE UNIQUE INDEX idx_scheduled_chat_running ON scheduled_chat_runs(task_id)
  WHERE status = 'running';
CREATE INDEX idx_scheduled_chat_notifications ON scheduled_chat_runs(notify)
  WHERE notify = 1;
CREATE INDEX idx_scheduled_chat_messages ON scheduled_chat_runs(message_id);
