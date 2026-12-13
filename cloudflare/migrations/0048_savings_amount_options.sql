ALTER TABLE savings_rules ADD COLUMN amount_options TEXT NOT NULL DEFAULT '[]';
UPDATE savings_rules SET amount_options = CASE
  WHEN max_cents IS NULL THEN json_array(amount_cents)
  ELSE json_array(amount_cents, max_cents)
END;
ALTER TABLE savings_rules DROP COLUMN max_cents;
ALTER TABLE savings_rules DROP COLUMN amount_cents;
