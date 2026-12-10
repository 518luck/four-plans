CREATE TABLE personal_diary_entries_new (
  id INTEGER PRIMARY KEY,
  date TEXT NOT NULL,
  content TEXT NOT NULL,
  version TEXT NOT NULL DEFAULT (lower(hex(randomblob(16))))
);

INSERT INTO personal_diary_entries_new (id, date, content, version)
SELECT rowid, note_key, content, version FROM personal_diary_entries;

DROP TABLE personal_diary_entries;
ALTER TABLE personal_diary_entries_new RENAME TO personal_diary_entries;

CREATE INDEX personal_diary_entries_date_id ON personal_diary_entries(date DESC, id DESC);
