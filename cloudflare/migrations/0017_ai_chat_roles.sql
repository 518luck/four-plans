CREATE TABLE ai_chat_roles (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  instructions TEXT NOT NULL
);
