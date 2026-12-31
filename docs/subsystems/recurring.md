# 持久计划与每日打卡

[持久计划面板](../../web/src/RecurringPanel.tsx) 按目标展示进度和打卡墙。[持久计划路由](../../cloudflare/src/routes/recurring.ts)调用 [recurringTasks.ts](../../cloudflare/src/recurringTasks.ts) 管理目标与每日记录，[看板](board.md) 展示生成的任务。

## 生成日与打卡日

- `generateRecurringTasks` 按北京时间自然日补齐任务，最多生成到今天。创建目标、读取看板、统计、打卡记录和导出等路径都会触发补齐，不依赖页面一直打开。创建接口返回补齐后的生成数，当天开始为 1，未来开始为 0。
- [持续时间表单](../../web/src/RecurringScheduleFields.tsx)把起止日都算在内，最多 3,651 天，截止日不得超过 9999 年 12 月 31 日。`getRecurringHistory` 按总天数逐日读取，不计算截止日之后的日期。
- `loadRecurringSchedule` 按用户设置的换日时间确定打卡日，默认北京时间 08:00。早上 07:59 可能已生成今天的任务，但当天看板的打卡项仍指向昨天。换日后，过去应打卡而没有完成记录的日期计为漏打，即使任务已删除。
- 打卡后推迟换日时间，打卡日可能退回昨天。今天已完成的记录仍计入已打卡天数、完成率和最长连续天数，当前连续天数只算到打卡日。新换日时间到达前，可以撤销这次打卡，撤销后须等到换日才能重新打卡。[看板与聊天编辑](../../cloudflare/src/tasks.ts)在完成持久任务时也按生成记录的原计划日校验，即使任务已经拖到其他日期，或旧看板还没有刷新。见[推迟换日测试](../../cloudflare/test/projection.test.mjs)。
- [计划工具](board.md#聊天操作计划总览)允许在聊天中勾选或撤销当前打卡（`set_plan_completion`），或调整每日过期时间（`set_recurring_cutoff`）。勾选或撤销需开启 `read_plans`、`read_plan_board` 和 `set_plan_completion`；换日时间不依赖读取工具，只需开启 `set_recurring_cutoff`。两种操作都须先确认，和手动设置共用 [cutoffStatements](../../cloudflare/src/recurringTasks.ts)。若用户已手动修改，旧卡片不能覆盖新时间。见[计划总览测试](../../cloudflare/test/board-tools.test.mjs)。

## 状态与约束

1. `recurring_plans` 保存当前目标及生成进度。修改进行中的目标前先补齐已到日期的任务，再按版本更新。成功时由 [D1 触发器](../../cloudflare/migrations/0001_initial.sql) 保存次日生效的 `recurring_revisions`，已生成的任务保留原内容。版本冲突返回 409。
2. 补齐时按每一天有效的规则写入 `recurring_occurrences` 并推进 `generated_until`。同一目标、同一计划日只有一条记录，首次插入才触发 `recurring_task_insert` 创建任务。
3. `checkInRecurringPlan` 按目标和原计划日找到任务。未来日期不能打卡。打卡可恢复软删除的任务，永久删除后保留生成记录，重试返回 409 和 `purged`。
4. [loadBoard](../../cloudflare/src/board.ts) 将已停止或结束日早于打卡日的目标放入回收站。从回收站搁置时，`setRecurringShelved` 将目标标记为停止，写入搁置时间并保留打卡历史。看板将它单独放在 `shelvedRecurringPlans`，移回回收站后保持停止。`restoreRecurringPlan` 清除搁置时间，用新起止日重启目标，保留旧记录。搁置期间不能永久删除。永久删除整个目标时，`deleteRecurringPlan` 一并清除任务、生成记录和规则版本。
5. 持久目标自动过期时，`trashedAt` 取结束日次日的换日时刻。从搁置箱移回时记录操作时间，搁置、恢复或延期后清除。修改换日设置时，仍在回收站的目标保留原移入时间，立即过期的目标记录设置变更时间，回到看板的目标清除移入时间。[迁移 0063](../../cloudflare/migrations/0063_recurring_trash_time.sql) 为回收站内已停止的旧目标用最后修改时间估算移入时间。旧目标自动过期的时间按升级时的换日设置推算。

持久计划面板在打开永久删除确认框时记录目标 ID 和版本。看板刷新后，如果目标已变更或已不在列表中，原确认框关闭。删除新版目标需要重新确认。见[看板刷新测试](../../web/test/board-refresh.test.mjs)。

## 验证

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[回收站移入时间与升级](../../cloudflare/test/trash-time.test.mjs)、[换日与漏打](../../cloudflare/test/projection.test.mjs)、[并发修改](../../cloudflare/test/recurring-concurrency.test.mjs)和[补齐、打卡、恢复与永久删除](../../cloudflare/test/api.test.mjs)。
