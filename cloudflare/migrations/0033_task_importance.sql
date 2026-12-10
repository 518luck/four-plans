DROP TRIGGER tasks_focus_insert;
DROP TRIGGER tasks_focus_update;
DROP INDEX one_focus_per_day;

ALTER TABLE tasks ADD COLUMN importance INTEGER NOT NULL DEFAULT 1 CHECK (importance IN (1, 2, 3, 4, 5));
UPDATE tasks SET importance = 5 WHERE priority = 1;
ALTER TABLE tasks DROP COLUMN priority;
