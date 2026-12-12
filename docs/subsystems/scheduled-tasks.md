# 定时任务

[Wrangler 配置](../../cloudflare/wrangler.jsonc)每分钟触发一次 [Worker 的 scheduled](../../cloudflare/src/index.ts)。[runScheduledTasks](../../cloudflare/src/scheduledTasks.ts) 使用同一个时刻并行检查[飞书提醒与戒烟回访](reminders.md)和多云日记。各自保留独立的开关、执行条件和写入规则。用户关闭页面后仍会执行。

## 多云日记

从「AI 聊天 → 更多 → 定时任务」或多云日记墙进入[任务面板](../../web/src/ScheduledTasksPanel.tsx)。以下接口均需登录。

- `GET /api/scheduled-tasks/mascot-diary` 读取开关、北京时间、当天日期和执行结果。未设置时默认关闭，时间为 22:00。
- `PUT /api/scheduled-tasks/mascot-diary` 保存 `enabled` 和 24 小时制的 `time` 到 D1 的 `settings.mascot_diary_schedule`。开关立即保存，单独改时间需点「保存时间」。
- `POST /api/scheduled-tasks/mascot-diary/run` 使用空对象立即执行今天的任务，无需开启定时。与自动执行共用 `runDiaryTask`，不接受指定其他日期或强制重写。

自动执行要求已开启且已到当天设定的时刻。错过某一分钟可在当天补执行，换日后不补写过去的日期。当天已有用户保存记录（含空白）时返回 `saved`，已有便签时返回 `ai` 或 `fallback`，只有 `idle` 才会尝试生成。面板保持打开时会在执行时间过后或换日时重新读取状态。刷新只发起查询，不触发写入。

## 写便签

1. [writeMascotDiary](../../cloudflare/src/mascotDiaryWriter.ts) 按北京时间对多云对话中的用户消息日期去重，计算距上次聊天的天数、最近连续聊天的天数及此前的间隔。今天聊过时距离为 0，从未聊过时为 `null`。
2. [自动草稿表](../../cloudflare/migrations/0036_mascot_diary_drafts.sql)以日期为主键。先检查当天没有已保存记录并插入备用问候，只有插入成功的调用才继续请求模型。并发执行、当天改时间和手动重复点击不会再调用模型。
3. 使用[助手配置](../../cloudflare/src/assistant.ts)的模型及[性格语气](../../shared/mascotPersonalities.mts)。取含当天在内近 14 天最多 8 条用户原话，每条最多 240 字。前 3 天最多两条自动便签仅用于避重。不读取普通聊天、个人日记、计划或助手回复，不调用聊天工具。遇到烦心事时提示模型优先温柔回应，避免猜测后续或催促回来。
4. [模型输入预算](../../cloudflare/src/chatModel.ts)不足时，先从请求中去掉旧便签，再去掉较早的消息。Worker 仍用第 3 步读到的全部便签查重。未选模型、无法容纳输入、模型失败、输出为空、过长或与其中任一便签完全重复时，保留备用问候。成功时只更新当日尚在的草稿。[日记预览与记忆](diary.md#多云日记预览)独立决定如何展示和保存。

## 验证

运行 `make test`。用[定时日记测试](../../cloudflare/test/diary-schedule.test.mjs)验证旧库升级、跨天、聊天中断与重逢、并发去重、模型失败和手动清空。用[提醒测试](../../cloudflare/test/reminder-dates.test.mjs)与[回访测试](../../cloudflare/test/quit-coach.test.mjs)确认原有触发路径。

使用隔离账号和模拟模型，在桌面和手机上改时间、保存并刷新，核对开关和时间。点「今天写一篇」后打开日记，确认能保存原文、编辑或清空，重复打开不会产生新便签。
