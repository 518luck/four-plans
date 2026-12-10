-- Recover a start date where the old calendar-week bounds and timestamps agree.
WITH legacy_dates AS (
  SELECT id,
         scheduled_date AS week_start,
         date(scheduled_date, '+6 days') AS week_end,
         date(created_at, '+8 hours') AS created_day,
         date(updated_at, '+8 hours') AS updated_day
  FROM tasks
  WHERE bucket = 'week'
), starts AS (
  SELECT id,
         CASE
           WHEN created_day BETWEEN week_start AND week_end THEN created_day
           WHEN created_day < week_start AND updated_day BETWEEN week_start AND week_end THEN updated_day
           ELSE week_start
         END AS start_date
  FROM legacy_dates
)
UPDATE tasks
SET scheduled_date = starts.start_date,
    version = version + 1
FROM starts
WHERE tasks.id = starts.id AND tasks.scheduled_date <> starts.start_date;
