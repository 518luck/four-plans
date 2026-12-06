ALTER TABLE ai_chat_roles ADD COLUMN category TEXT NOT NULL DEFAULT 'role'
  CHECK (category IN ('role', 'skill'));

INSERT INTO ai_chat_roles (id, user_id, name, instructions, category)
SELECT 'custom_' || id, user_id, name, instructions, 'skill'
FROM ai_chat_skills
ORDER BY rowid;

DROP TABLE ai_chat_skills;
