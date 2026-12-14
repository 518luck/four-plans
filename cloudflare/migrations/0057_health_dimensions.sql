-- Expand the kind constraint without changing stored IDs, versions or details.
CREATE TABLE health_records_new (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (
    'sleep', 'meal', 'water', 'exercise', 'body',
    'mood', 'stress', 'growth', 'relationship', 'connection',
    'habit', 'environment', 'prevention'
  )),
  details TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 1
);
INSERT INTO health_records_new(id, date, time, kind, details, version)
SELECT id, date, time, kind, details, version FROM health_records;
DROP TABLE health_records;
ALTER TABLE health_records_new RENAME TO health_records;
CREATE INDEX health_records_date ON health_records(date, time);
CREATE UNIQUE INDEX health_sleep_day ON health_records(date) WHERE kind = 'sleep';
