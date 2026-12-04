ALTER TABLE ai_chat_sessions
  ADD COLUMN space TEXT NOT NULL DEFAULT 'chat' CHECK (space IN ('chat', 'mascot'));

-- Openings generated before spaces were introduced were saved as the first
-- assistant message with an empty model. Regular chats started with the user.
UPDATE ai_chat_sessions AS session
SET space = 'mascot'
WHERE (
  SELECT role = 'assistant' AND model = ''
  FROM ai_chat_messages
  WHERE session_id = session.id
  ORDER BY created_at, rowid
  LIMIT 1
);

CREATE INDEX idx_ai_chat_sessions_space_updated
  ON ai_chat_sessions(user_id, space, updated_at DESC);
