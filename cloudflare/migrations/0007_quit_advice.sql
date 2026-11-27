CREATE TABLE quit_advice_favorites (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  text TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  source TEXT NOT NULL DEFAULT 'builtin' CHECK(source IN ('ai', 'builtin', 'custom')),
  created_at TEXT NOT NULL
);

CREATE INDEX quit_advice_favorites_created ON quit_advice_favorites(user_id, created_at DESC);
