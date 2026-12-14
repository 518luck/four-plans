-- One verified edition covers its entire year and the next January and February.
CREATE TABLE life_map_almanac (
  year INTEGER PRIMARY KEY,
  dates_json TEXT NOT NULL CHECK (json_valid(dates_json)),
  source TEXT NOT NULL,
  synced_at TEXT NOT NULL
);
