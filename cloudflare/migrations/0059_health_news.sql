CREATE TABLE health_news (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  checked_on TEXT NOT NULL,
  items_json TEXT NOT NULL
);
