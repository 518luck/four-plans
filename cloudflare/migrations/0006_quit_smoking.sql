CREATE TABLE quit_profiles (
  user_id INTEGER PRIMARY KEY REFERENCES users(id),
  started_at TEXT NOT NULL,
  initial_started_at TEXT NOT NULL,
  cigarettes_per_day INTEGER NOT NULL,
  price_per_pack REAL NOT NULL,
  cigarettes_per_pack INTEGER NOT NULL DEFAULT 20,
  longest_streak_seconds INTEGER NOT NULL DEFAULT 0,
  relapse_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL
);

CREATE TABLE quit_events (
  id TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  kind TEXT NOT NULL CHECK(kind IN ('craving', 'relapse')),
  trigger_tag TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  streak_seconds INTEGER NOT NULL DEFAULT 0,
  occurred_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX quit_events_timeline ON quit_events(user_id, occurred_at DESC, created_at DESC);
