CREATE TABLE quit_coach_state (
  user_id INTEGER NOT NULL PRIMARY KEY REFERENCES users(id),
  generation TEXT NOT NULL,
  baseline_json TEXT NOT NULL DEFAULT '{}' CHECK (json_valid(baseline_json)),
  context_since_ms INTEGER NOT NULL
);

CREATE TABLE quit_coach_episodes (
  user_id INTEGER NOT NULL REFERENCES quit_coach_state(user_id) ON DELETE CASCADE,
  episode_id TEXT NOT NULL,
  started_at_ms INTEGER NOT NULL,
  trigger_key TEXT,
  strategy_key TEXT NOT NULL,
  followup_due_at_ms INTEGER NOT NULL,
  push_claimed_at_ms INTEGER,
  push_sent_at_ms INTEGER,
  craving_eased INTEGER CHECK (craving_eased IN (0, 1)),
  strategy_feedback TEXT CHECK (strategy_feedback IN ('helped', 'did_not_help', 'not_tried')),
  smoked_1h INTEGER CHECK (smoked_1h IN (0, 1)),
  smoked_24h INTEGER CHECK (smoked_24h IN (0, 1)),
  PRIMARY KEY (user_id, episode_id)
);

CREATE INDEX quit_coach_episodes_recent
  ON quit_coach_episodes(user_id, started_at_ms DESC);

CREATE INDEX quit_coach_episodes_due
  ON quit_coach_episodes(user_id, followup_due_at_ms)
  WHERE strategy_feedback IS NULL;

CREATE INDEX quit_coach_episodes_push_due
  ON quit_coach_episodes(followup_due_at_ms)
  WHERE strategy_feedback IS NULL AND push_claimed_at_ms IS NULL;
