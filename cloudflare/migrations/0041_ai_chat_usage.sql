ALTER TABLE ai_chat_messages ADD COLUMN usage_json TEXT CHECK (json_valid(usage_json) OR usage_json IS NULL);
