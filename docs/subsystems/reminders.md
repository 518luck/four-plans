# 飞书提醒与戒烟回访

在「AI 聊天 → 更多 → 插件 → 扩展」的「用户扩展」下点[飞书机器人提醒](../../web/src/FeishuReminderExtension.tsx)，打开设置弹窗。计划提醒和[戒烟回访](quit.md)各有自己的开关，共用 Webhook 地址和可选的签名密钥。点击「发送测试消息」会向当前填写的地址实际发送消息。

卡片按已保存的设置显示「未配置」「已停用」「仅计划提醒」「仅戒烟回访」或「全部启用」。[聊天更多面板](../../web/src/ChatMorePanel.tsx)只在「扩展」或「感知范围」页打开时，通过[提醒接口](../../cloudflare/src/routes/reminders.ts) `GET /api/settings/reminder` 单独读取设置。[提醒表单](../../web/src/ReminderSettingsPanel.tsx)通过同路径的 PUT 保存到 D1 的 `settings`，成功后更新卡片并关闭弹窗。

[设置刷新](README.md#工作区导航与刷新)后，表单只保留本地改过的字段，其余字段采用最新设置。只有地址和密钥都与测试时一致，表单才显示该次测试结果。见[提醒表单刷新测试](../../web/test/board-refresh.test.mjs)。

## 计划提醒

1. [计划编辑器](../../web/src/TaskEditor.tsx)给新建或尚未设提醒的计划预填默认提前量。已有提醒沿用原值，0 表示准时提醒。[validateTask](../../cloudflare/src/domain.ts) 在有提醒时间时将缺省的提醒日设为计划日。[updateTask](../../cloudflare/src/tasks.ts) 在计划改期且未另传提醒日时同步改期。提醒日期、时间或提前量变更会清除已发送标记。
2. [reminderAt](../../shared/planDates.mts) 从北京时间的提醒时刻减去提前分钟数，允许跨午夜。[pendingReminderAt](../../cloudflare/src/reminders.ts) 排除无提醒时间、已完成、已提醒、已搁置或在回收站的任务。[看板](../../cloudflare/src/board.ts) 从所有候选任务中选择尚未到期的最近一条，显示它不代表已开启飞书发送。
3. [定时任务](scheduled-tasks.md)每分钟调用 [sendScheduledReminders](../../cloudflare/src/reminders.ts)，分别检查两种开关和 Webhook。计划提醒扫描提醒日为今天或明天且已到触发时刻的任务。

聊天中新建或变更提醒时，[requireFutureReminder](../../cloudflare/src/planTools.ts) 要求扣除提前量后的触发时刻晚于当前请求时间。[看板编辑](../../cloudflare/src/boardChanges.ts)和[多云改期](../../cloudflare/src/planProposal.ts)在生成草案和用户确认时各检查一次。提醒设置未变时，已经过去的提醒不会阻止其他编辑。见[改期测试](../../cloudflare/test/mascot-actions.test.mjs)和[看板工具测试](../../cloudflare/test/board-tools.test.mjs)。

## 两种发送结果

[sendFeishuNotification](../../cloudflare/src/reminders.ts) 供测试发送、计划提醒和戒烟回访共用。HTTP 请求成功后，回执还需包含 `code` 或 `StatusCode`，且返回的状态码都必须为数字 0。空响应、非 JSON 和不明确的回执按发送失败处理。

- **计划提醒**发送前通过条件更新[领取任务](../../cloudflare/migrations/0050_reminder_claim.sql)，同一任务只有领取成功的执行者发送。发送失败释放领取，执行中断超过五分钟可重新领取。成功后检查日期、时间、提前量及任务状态是否仍匹配，再写入 `reminded_at`。请求期间改期的提醒不会被旧回执标记为已发送。失败会记录错误，仍在扫描范围内的任务下次可以重试。
- **戒烟回访**由 [sendDueQuitFollowups](../../cloudflare/src/quitCoach.ts) 先标记已领取的到期记录，再发送通用提示。成功后另记发送时间，失败也不会再次领取。用户是否已反馈由回访记录决定。

排查计划提醒时按 `reminder.send_failed` 和 `taskId` 查找记录。若 `upstreamStatus` 为 200，检查 `reason`。非 JSON 回执为 `invalid_json`，缺少状态码为 `missing_receipt`，状态码类型或数值不合法为 `invalid_receipt`，明确拒绝为 `rejected` 并附带飞书的数字错误码 `upstreamCode`。[应用日志](README.md#应用日志)中 `upstreamBody` 保留飞书的失败回执原文，包括 JSON 中的 `msg` 或网关错误文本，`upstreamRequestId` 保留飞书返回的请求编号（包括 `X-Tt-Logid`）。对回显的 Webhook 地址、密钥、签名、计划标题和备注脱敏。测试发送失败时，页面显示 HTTP 状态或数字错误码和操作提示。

[戒烟回访](../../cloudflare/src/quitCoach.ts)失败时按 `quit.followup_failed` 和 `episodeId` 查找记录。`stage` 为 `send` 表示发送失败，为 `mark_sent` 表示已发送但未能写入发送时间。

## 验证

在桌面和手机上搜索「飞书」或「Webhook」，核对[扩展列表](../../web/test/chat-catalog.test.mjs)只显示匹配的用户扩展。分别开启计划提醒和戒烟回访，保存后重新打开，核对两个开关和卡片状态。更改默认提前量后，新建计划应采用新值，已有提醒应保留原值。

按[分级测试](../code-standards.md#分级测试)选择受影响的场景。使用模拟出站请求的[提醒日期测试](../../cloudflare/test/reminder-dates.test.mjs)验证跨午夜、改期和过期行为，用[回访测试](../../cloudflare/test/quit-coach.test.mjs)验证独立开关、并发领取和失败处理。
