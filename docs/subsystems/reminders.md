# 飞书提醒与戒烟回访

[ReminderSettingsPanel](../../web/src/ReminderSettingsPanel.tsx) 从看板数据读取提醒设置，通过 `PUT /api/settings/reminder` 保存到 D1 的 `settings`。计划提醒和[戒烟回访](quit.md)共用 Webhook，各有自己的开关。面板的测试按钮会向目标地址实际发送消息。

## 计划提醒

1. [validateTask](../../cloudflare/src/domain.ts) 在有提醒时间时将缺省的提醒日设为计划日。[updateTask](../../cloudflare/src/tasks.ts) 在计划改期且未另传提醒日时同步改期。编辑或从回收站恢复计划时，提醒日期、时间或提前量变化会同时清除旧领取和已发送标记。只改标题等无关字段时保留两者。
2. [reminderAt](../../shared/planDates.mts) 从北京时间的提醒时刻减去提前分钟数，允许跨午夜。[pendingReminderAt](../../cloudflare/src/reminders.ts) 排除无提醒时间、已完成、已提醒或在回收站的任务。[看板](../../cloudflare/src/board.ts) 从所有候选任务中选择尚未到期的最近一条，显示它不代表已开启飞书发送。
3. [定时任务](scheduled-tasks.md)每分钟调用 [sendScheduledReminders](../../cloudflare/src/reminders.ts)，分别检查两种开关和 Webhook。计划提醒扫描提醒日为今天或明天且已到触发时刻的任务。

## 两种发送结果

- **计划提醒**发送前通过条件更新[领取任务](../../cloudflare/migrations/0050_reminder_claim.sql)，同一任务只有领取成功的执行者发送。发送失败释放领取，执行中断超过五分钟可重新领取。无论发送成功或失败，只释放领取时刻、提醒日期、时间和提前量都匹配的领取。成功时还要求任务未完成且未删除，才写入 `reminded_at`。失败会记录错误，仍在扫描范围内的任务下次可以重试。
- **戒烟回访**由 [sendDueQuitFollowups](../../cloudflare/src/quitCoach.ts) 先标记已领取的到期记录，再发送通用提示。成功后另记发送时间，失败也不会再次领取。用户是否已反馈由回访记录决定。

## 验证

按[分级测试](../code-standards.md#分级测试)选择受影响的场景。使用模拟出站请求的[提醒日期测试](../../cloudflare/test/reminder-dates.test.mjs)验证跨午夜、改期、回收站恢复、并发领取和旧回执迟到，用[回访测试](../../cloudflare/test/quit-coach.test.mjs)验证独立开关、并发领取和失败处理。
