CREATE TABLE ai_chat_attachments (
  path TEXT PRIMARY KEY,
  message_id TEXT NOT NULL REFERENCES ai_chat_messages(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  lines INTEGER NOT NULL,
  size INTEGER NOT NULL,
  content TEXT NOT NULL
);
CREATE INDEX idx_ai_chat_attachments_message ON ai_chat_attachments(message_id);
