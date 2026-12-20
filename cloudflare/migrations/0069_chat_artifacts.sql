CREATE TABLE ai_chat_artifacts (
  message_id TEXT NOT NULL REFERENCES ai_chat_messages(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  data BLOB NOT NULL,
  PRIMARY KEY (message_id, name)
);
