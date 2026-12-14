CREATE TABLE health_records (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('sleep', 'mood', 'meal')),
  details TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX health_records_date ON health_records(date, time);
CREATE UNIQUE INDEX health_sleep_day ON health_records(date) WHERE kind = 'sleep';
