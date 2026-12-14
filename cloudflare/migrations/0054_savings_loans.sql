CREATE TABLE savings_loans (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  monthly_cents INTEGER NOT NULL CHECK (monthly_cents BETWEEN 1 AND amount_cents),
  repaid_cents INTEGER NOT NULL CHECK (repaid_cents BETWEEN 0 AND amount_cents),
  version TEXT NOT NULL
);
