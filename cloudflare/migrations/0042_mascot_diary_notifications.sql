ALTER TABLE mascot_diary_drafts ADD COLUMN notify INTEGER NOT NULL DEFAULT 0;
CREATE INDEX idx_mascot_diary_notifications ON mascot_diary_drafts(notify)
  WHERE notify = 1;
