-- Old horizontal positions have no calendar meaning. Keep tasks, diary entries
-- and the existing task-status trigger, but start the timeline without flags.
DELETE FROM life_map_flags;
DELETE FROM settings WHERE key = 'life_map_scene';
ALTER TABLE life_map_flags DROP COLUMN x;
ALTER TABLE life_map_flags ADD COLUMN target_on TEXT NOT NULL;
