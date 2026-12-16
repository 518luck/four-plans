ALTER TABLE recurring_plans ADD COLUMN trashed_at TEXT;

-- Older stopped goals have no separate record of when they entered the trash.
UPDATE recurring_plans SET trashed_at = updated_at
WHERE status <> 'active' AND shelved_at IS NULL;
