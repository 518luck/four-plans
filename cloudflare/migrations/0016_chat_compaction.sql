ALTER TABLE ai_chat_sessions ADD COLUMN context_summary TEXT NOT NULL DEFAULT '';
ALTER TABLE ai_chat_sessions ADD COLUMN compacted_through TEXT NOT NULL DEFAULT '';
