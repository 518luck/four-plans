CREATE TABLE savings_entries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('income', 'fixed', 'variable')),
  category TEXT NOT NULL,
  note TEXT NOT NULL,
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  version TEXT NOT NULL
);
CREATE INDEX savings_entries_date ON savings_entries(date, id);

CREATE TABLE savings_assets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('fixed', 'liquid')),
  amount_cents INTEGER NOT NULL CHECK (amount_cents >= 0),
  version TEXT NOT NULL
);

CREATE TABLE savings_salary (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  amount_cents INTEGER NOT NULL CHECK (amount_cents > 0),
  payday INTEGER NOT NULL CHECK (payday BETWEEN 1 AND 31),
  version TEXT NOT NULL
);
