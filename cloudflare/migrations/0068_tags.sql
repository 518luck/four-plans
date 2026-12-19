CREATE TABLE tags (
  id TEXT PRIMARY KEY NOT NULL,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  scope TEXT NOT NULL CHECK (scope IN ('plan', 'blog')),
  name TEXT NOT NULL COLLATE NOCASE,
  color TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  created_at TEXT,
  UNIQUE (user_id, scope, name)
);

-- Keep the IDs stored in tasks.tag_ids, including tags with no recorded date.
INSERT INTO tags (id, user_id, scope, name, color, description, created_at)
SELECT id, user_id, 'plan', name, color, description, created_at FROM task_tags;
DROP TABLE task_tags;

ALTER TABLE blog_posts ADD COLUMN tag_ids TEXT NOT NULL DEFAULT '[]';
