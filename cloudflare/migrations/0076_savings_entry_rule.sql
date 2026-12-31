-- 旧版将固定开支改成收入或普通支出后，原到期日仍被占用。
UPDATE savings_entries
SET rule_id = NULL, due_date = NULL
WHERE kind <> 'fixed' AND rule_id IS NOT NULL;
