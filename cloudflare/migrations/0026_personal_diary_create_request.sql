ALTER TABLE personal_diary_entries ADD COLUMN create_request_id TEXT;

CREATE UNIQUE INDEX personal_diary_entries_create_request_id ON personal_diary_entries(create_request_id);
