CREATE TABLE life_map_festivals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  date TEXT NOT NULL,
  yearly INTEGER NOT NULL CHECK (yearly IN (0, 1)),
  scene TEXT,
  effect TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
