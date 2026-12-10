-- Recover a start date where the old calendar-month bounds and timestamps agree.
WITH legacy_dates AS (
  SELECT id,
         scheduled_date AS month_start,
         date(scheduled_date, '+1 month', '-1 day') AS month_end,
         date(created_at, '+8 hours') AS created_day,
         date(updated_at, '+8 hours') AS updated_day
  FROM tasks
  WHERE bucket = 'month' AND substr(scheduled_date, 9, 2) = '01'
), starts AS (
  SELECT id,
         CASE
           WHEN created_day BETWEEN month_start AND month_end THEN created_day
           WHEN created_day < month_start AND updated_day BETWEEN month_start AND month_end THEN updated_day
           ELSE month_start
         END AS start_date
  FROM legacy_dates
)
UPDATE tasks
SET scheduled_date = starts.start_date,
    version = version + 1
FROM starts
WHERE tasks.id = starts.id AND tasks.scheduled_date <> starts.start_date;
