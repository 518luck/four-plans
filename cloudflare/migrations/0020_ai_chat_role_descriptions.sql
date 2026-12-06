ALTER TABLE ai_chat_roles ADD COLUMN description TEXT NOT NULL DEFAULT '';

UPDATE ai_chat_roles
SET description = CASE id
  WHEN 'quit_coach' THEN '陪你应对烟瘾，回顾戒烟进展。'
  WHEN 'strict_coach' THEN '帮你抓住今天的重点，找出能马上开始的一步。'
  WHEN 'warm_cheer' THEN '听你说说最近的感受，也为每一点进展加油。'
  WHEN 'general' THEN '回答日常问题，帮你梳理思路和计划。'
END
WHERE id IN ('quit_coach', 'strict_coach', 'warm_cheer', 'general');
