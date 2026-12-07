CREATE TABLE personal_diary_entries_new (
  note_key TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT (lower(hex(randomblob(16))))
);

INSERT INTO personal_diary_entries_new (note_key, content)
SELECT note_key, content FROM personal_diary_entries;

DROP TABLE personal_diary_entries;
ALTER TABLE personal_diary_entries_new RENAME TO personal_diary_entries;
