CREATE TABLE savings_rules (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('daily', 'weekdays', 'monthly')),
  start_date TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  max_cents INTEGER CHECK (max_cents > amount_cents),
  version TEXT NOT NULL
);

ALTER TABLE savings_entries ADD COLUMN rule_id INTEGER;
ALTER TABLE savings_entries ADD COLUMN due_date TEXT;
CREATE UNIQUE INDEX savings_entries_due ON savings_entries(due_date, rule_id);
