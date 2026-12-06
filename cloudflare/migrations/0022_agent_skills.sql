CREATE TABLE ai_chat_skills (
  user_id INTEGER NOT NULL DEFAULT 1,
  name TEXT NOT NULL,
  description TEXT NOT NULL,
  markdown TEXT NOT NULL,
  PRIMARY KEY (user_id, name)
);

WITH legacy AS (
  SELECT user_id, 'legacy-' || substr(id, 8) AS skill_name,
    CASE WHEN trim(description) = '' THEN name ELSE name || ' · ' || description END AS summary,
    instructions
  FROM ai_chat_roles WHERE category = 'skill'
)
INSERT INTO ai_chat_skills (user_id, name, description, markdown)
SELECT user_id, skill_name, summary,
  '---' || char(10) || 'name: ' || skill_name || char(10) ||
  'description: ' || json_quote(summary) || char(10) || '---' || char(10) || instructions
FROM legacy;

UPDATE ai_chat_sessions SET persona = 'general'
WHERE persona IN (SELECT id FROM ai_chat_roles WHERE category = 'skill');

UPDATE settings SET value = json_set(value, '$.persona', 'general')
WHERE key = 'mascot_chat_settings'
  AND json_extract(value, '$.persona') IN (SELECT id FROM ai_chat_roles WHERE category = 'skill');

UPDATE settings SET value = json_set(value, '$.mascotPersona', 'general')
WHERE key = 'mascot_chat_settings'
  AND json_extract(value, '$.mascotPersona') IN (SELECT id FROM ai_chat_roles WHERE category = 'skill');

DELETE FROM ai_chat_roles WHERE category = 'skill';
ALTER TABLE ai_chat_roles DROP COLUMN category;
