CREATE TABLE personal_diary_entries (
  note_key TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
