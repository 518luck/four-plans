CREATE TABLE ai_chat_skill_files (
  user_id INTEGER NOT NULL,
  name TEXT NOT NULL,
  path TEXT NOT NULL,
  base64 TEXT NOT NULL,
  PRIMARY KEY (user_id, name, path),
  FOREIGN KEY (user_id, name) REFERENCES ai_chat_skills(user_id, name) ON DELETE CASCADE
);
