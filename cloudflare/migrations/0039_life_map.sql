CREATE TABLE life_map_flags (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  x REAL NOT NULL CHECK (x BETWEEN 0 AND 1),
  y REAL NOT NULL CHECK (y BETWEEN 0 AND 1),
  completed_on TEXT,
  task_id TEXT REFERENCES tasks(id) ON DELETE SET NULL,
  diary_id INTEGER REFERENCES personal_diary_entries(id) ON DELETE SET NULL,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX life_map_task ON life_map_flags(task_id);

-- Keep the milestone and its last completion date when a plan is removed.
CREATE TRIGGER life_map_task_status AFTER UPDATE OF done, deleted_at ON tasks
WHEN NEW.done <> OLD.done OR NEW.deleted_at IS NOT OLD.deleted_at
BEGIN
  UPDATE life_map_flags
  SET completed_on = CASE WHEN NEW.done THEN date(NEW.completed_at, '+8 hours') END,
      task_id = CASE WHEN NEW.deleted_at IS NULL THEN NEW.id END,
      version = version + 1
  WHERE task_id = NEW.id;
END;
