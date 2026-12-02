ALTER TABLE quit_coach_episodes
  ADD COLUMN suggestions_json TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(suggestions_json));

-- Older episodes stored only a strategy key. Preserve the action the user saw.
WITH previous_actions(strategy_key, title, action) AS (
  VALUES
    ('change_location', '换个地方待五分钟',
     '把烟和打火机放远，离开常抽烟的位置，去一个无烟的地方待五分钟。烟瘾还在时，就再等五分钟。'),
    ('water_break', '倒杯水，给自己五分钟',
     '设五分钟计时，倒一杯水，到无烟的地方慢慢喝几口。等计时结束，再决定接下来要做什么。'),
    ('keep_hands_busy', '让双手忙五分钟',
     '把烟放到够不着的地方，选手边一件小事，比如叠衣服或整理桌面，专心做五分钟。'),
    ('ask_for_company', '找人聊五分钟',
     '给信任的人发一句「我现在有点想抽烟，可以陪我聊五分钟吗？」等回复时先离开抽烟的地方。'),
    ('change_routine', '用五分钟换个习惯',
     '先把手里的烟放下，去刷牙或嚼无糖口香糖。留出五分钟，做一件和抽烟无关的小事。')
)
UPDATE quit_coach_episodes AS episode
SET suggestions_json = json_array(json_object(
  'title', previous_actions.title, 'text', previous_actions.action, 'source', 'builtin'
))
FROM previous_actions
WHERE episode.strategy_key = previous_actions.strategy_key;
