UPDATE tasks
SET deleted_at = cancelled_at,
    priority = 0,
    version = version + 1
WHERE deleted_at IS NULL AND cancelled_at IS NOT NULL AND cancelled_at <> '';

ALTER TABLE tasks DROP COLUMN cancelled_at;
