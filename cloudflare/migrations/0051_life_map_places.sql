CREATE TABLE life_map_places (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL,
  start_on TEXT NOT NULL,
  end_on TEXT,
  address TEXT NOT NULL DEFAULT '',
  memory TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  CHECK (end_on IS NULL OR end_on >= start_on)
);
