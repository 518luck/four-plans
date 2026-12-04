-- Move the old undated note to the latest date without a saved diary entry.
DELETE FROM mascot_notes
WHERE note_key = 'memory' AND trim(content, char(9, 10, 13, 32)) = '';

WITH RECURSIVE candidate(day) AS (
  SELECT date('now', '+8 hours')
  UNION ALL
  SELECT date(day, '-1 day')
  FROM candidate
  WHERE EXISTS (SELECT 1 FROM mascot_notes WHERE note_key = day)
)
UPDATE mascot_notes
SET note_key = (
  SELECT day FROM candidate
  WHERE NOT EXISTS (SELECT 1 FROM mascot_notes WHERE note_key = day)
  LIMIT 1
)
WHERE note_key = 'memory';
