-- One automatic draft per Beijing day. Only mascot_notes is user-approved memory.
CREATE TABLE mascot_diary_drafts (
  date TEXT PRIMARY KEY,
  content TEXT NOT NULL,
  quiet INTEGER NOT NULL CHECK (quiet IN (0, 1)),
  source TEXT NOT NULL CHECK (source IN ('ai', 'fallback'))
);

-- Saving or clearing the note replaces the draft, including during generation.
CREATE TRIGGER mascot_diary_discard_draft AFTER INSERT ON mascot_notes
BEGIN
  DELETE FROM mascot_diary_drafts WHERE date = NEW.note_key;
END;
