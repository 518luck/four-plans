# 定时任务

[Wrangler 配置](../../cloudflare/wrangler.jsonc)每分钟触发一次 [Worker 的 scheduled](../../cloudflare/src/index.ts)。[runScheduledTasks](../../cloudflare/src/scheduledTasks.ts) 使用同一个时刻并行检查定时聊天、[飞书提醒与戒烟回访](reminders.md)和多云日记。各自保留独立的开关、执行条件和写入规则。用户关闭页面后仍会执行。所有管理和通知接口均需登录。

[人生地图历书同步](life-map.md#历法和放假安排)和[健康科普同步](health.md#健康科普)各自使用独立的每日触发器，不参与每分钟的任务检查。

## 定时聊天

从「AI 聊天 → 更多 → 定时任务」进入[列表](../../web/src/ScheduledTasksPanel.tsx)。搜索匹配名称、说明、模型和重复方式。可筛选已安排、已暂停或已结束的任务。宽屏点任务后并排展示列表和详情，手机端点关闭回到列表。

### 配置与触发

- 添加定时聊天、编辑定时聊天和编辑多云日记共用[设置弹窗](../../web/src/ScheduledTaskEditor.tsx)，提供名称、说明、重复方式、北京时间、通知、上下文、模型和思考强度。名称留空时取说明首句的前 24 个字。说明限制在 1–4000 字。模型和强度来自普通聊天的[模型清单](../../web/src/aiChatModels.ts)。定时聊天保存时确定供应商、模型及可选强度。任务不保存密钥。
- [管理接口](../../cloudflare/src/scheduledChatRoutes.ts)的 `GET /api/scheduled-tasks` 返回聊天任务和日记设置，`POST` 新建后立即启用。`PUT /api/scheduled-tasks/:id` 编辑配置，已暂停的任务保持暂停。`PATCH` 用 `enabled` 暂停或恢复，`DELETE` 删除任务和运行记录，保留已经生成的普通聊天。运行中不能同时编辑、删除或重复启动。
- [时间计算](../../shared/chatSchedule.mts)按北京时间安排一次、每天、周一到周五、每周所选日或每月指定日。周一为 1，周日为 7。短月没有指定日时取最后一天。新建、编辑或恢复从下一个将来的时刻开始。一次性任务需要未来的日期时间，执行后结束，重新编辑日期时间可以再次安排。
- [迁移](../../cloudflare/migrations/0040_scheduled_chats.sql)新增 `scheduled_chats` 和 `scheduled_chat_runs`。前者保存配置、状态、下次执行的 UTC 时间和最近一次成功的会话。后者记录时间、状态、实际模型、强度、回复引用和错误。已有日记和聊天数据不变。

### 执行与历史

1. [runDueChats](../../cloudflare/src/scheduledChats.ts) 按到期先后每分钟最多取两项，为同一轮的日记、提醒和聊天工具预留 [D1 请求额度](https://developers.cloudflare.com/d1/platform/limits/)。余下的到期任务下一轮继续。错过多期只执行一次，按当前时间计算下一期。
2. `POST /api/scheduled-tasks/:id/run` 用空对象立即运行，暂停期间也可以使用。未到期的手动运行保留原定时间。若已经到期，则和自动执行共用当期。`runScheduledChat` 用一次 D1 批处理登记运行并推进到期时间。领取时核对配置、状态和下次时间，唯一索引限制同一任务只有一条运行中的记录。运行中断超过五分钟时标记为失败，解除占用。到期运行按通知设置提醒失败，关闭通知和未到期的手动运行保持静默。迟到的结果不会覆盖超时状态。
3. 调用[普通聊天](chat.md#会话与上下文)的 `sendAiChatMessage`。任务说明作为用户消息，系统指令补充当前北京时间。模型沿用普通聊天的角色、技能、工具权限与上下文预算。默认续接该任务最近一次成功的聊天，包括用户后续的手动追问。开启「每次运行时都开启新聊天」时不传会话 ID。失败仅记录原因，当期不再自动重试。
4. `GET /api/scheduled-tasks/:id/runs` 按新到旧每页返回 10 条，可用 `before` 读取下一页。[运行详情](../../web/src/ScheduledRunHistory.tsx)按回复 ID 取出本次结果，历史列表显示首行摘要。展开可查看完整 Markdown 并打开原聊天，直接定位到这一轮。删除聊天后保留执行元数据，移除回复引用。下次运行会重新建立会话。
5. 自动执行可选「每次运行」「重要更新」或「关闭」。重要更新包括首次成功、与上次结果不同、从失败恢复和运行失败。[站内通知](../../web/src/useScheduledChatNotices.ts)在登录、页面恢复可见以及前台每分钟通过 `POST /api/scheduled-tasks/notifications` 领取待显示的提醒。点击「查看」打开该任务。通知不向外部服务发送聊天内容。

## 多云日记

在列表中点多云日记，或从多云日记墙进入[任务详情](../../web/src/DiaryScheduleDetails.tsx)。详情直接展示最近一篇正文，可展开历史记录或查看日记墙。右上角「⋯」提供立即运行、暂停和恢复，铅笔打开共用表单，「×」关闭详情。内置任务写入日记墙，不创建普通聊天，也不提供删除任务的操作。

- `GET /api/scheduled-tasks/mascot-diary` 读取配置、当天日期和执行结果。未设置时默认暂停，预设每天 22:00。原有配置保留开关和时间，未指定重复规则时按每天执行。
- `GET /api/scheduled-tasks/mascot-diary/entries` 由 [recentDiaryEntries](../../cloudflare/src/scheduledTasks.ts) 按北京时间日期倒序返回最近 10 篇自动便签、备用问候或已保存正文。显示日期和实际内容，手动保存的日记单独标识，清空后不再展示该篇。[日记墙](diary.md#多云日记预览)的活动预览不计入任务结果。
- `PUT /api/scheduled-tasks/mascot-diary` 将名称、写作要求、重复规则 `rule`、时间 `time`、通知、上下文范围 `todayOnly`、模型和思考强度写入 D1 的 `settings.mascot_diary_schedule`。保存表单保留原启用状态。`PATCH` 只切换 `enabled`，保留其他配置。
- `POST /api/scheduled-tasks/mascot-diary/run` 使用空对象立即执行今天的任务，无需开启定时。与自动执行共用 `runDiaryTask`，不接受指定其他日期或强制重写。

列表和后台共用 [diaryNextRun](../../shared/chatSchedule.mts)，支持定时聊天的全部重复方式。自动执行要求已开启且已到所选日期的设定时刻。错过某一分钟可在当天补执行，换日后不补写过去的日期。当天已有用户保存记录（含空白）时返回 `saved`，已有便签时返回 `ai` 或 `fallback`，只有 `idle` 才会尝试生成。一次性任务安排在将来，当天已有记录时需另选日期。面板刷新只发起查询，不触发写入。

通知默认关闭。[通知迁移](../../cloudflare/migrations/0042_mascot_diary_notifications.sql)给草稿增加 `notify` 标记，历史便签初始为 0。定时生成后按设置标记每次运行或重要更新（首次、内容变化、备用问候）。站内通知接口领取后清除标记。手动运行不产生通知。用户保存或清空日记时，对应草稿和待领取的通知一起移除。

## 写便签

1. [writeMascotDiary](../../cloudflare/src/mascotDiaryWriter.ts) 按北京时间对多云对话中的用户消息日期去重，计算距上次聊天的天数、最近连续聊天的天数及此前的间隔。今天聊过时距离为 0，从未聊过时为 `null`。
2. [自动草稿表](../../cloudflare/migrations/0036_mascot_diary_drafts.sql)以日期为主键。先检查当天没有已保存记录并插入备用问候，只有插入成功的调用才继续请求模型。并发执行、当天改时间和手动重复点击不会再调用模型。
3. 默认使用[助手配置](../../cloudflare/src/assistant.ts)的模型及最低可用思考强度。可单独指定模型和强度，使用多云当前的[性格名称和回复口吻](../../shared/mascotPersonalities.mts)。[主动搭话的开关及生成规则](chat.md#性格设置)不影响日记。任务说明作为写作要求传给模型。取含当天在内近 14 天最多 8 条用户原话，每条最多 240 字。前 3 天最多两条自动便签仅用于避重。开启「仅参考当天的对话」时只计算当天的聊天情况，不向模型发送旧消息或旧便签。不读取普通聊天、个人日记、计划或助手回复，不调用聊天工具。
4. [模型输入预算](../../cloudflare/src/chatModel.ts)不足时，先从请求中去掉旧便签，再去掉较早的消息。Worker 仍用第 3 步读到的全部便签查重。未选模型、无法容纳输入、模型失败、输出为空、过长或与其中任一便签完全重复时，保留备用问候。成功时只更新当日尚在的草稿。[日记预览与记忆](diary.md#多云日记预览)独立决定如何展示和保存。

## 验证

[调度接口测试](../../cloudflare/test/scheduled-chats.test.mjs)使用临时 D1 和模拟模型，覆盖旧库升级、登录、定时与手动触发、工具、强度、连续追问、独立聊天、并发、失败、通知、历史分页和删除。[日期测试](../../web/test/scheduled-chats.test.mjs)覆盖北京时间、周末、月末、闰年和换年。

在桌面和手机端添加任务，展开高级设置，切换模型后检查强度选项。立即运行两次，分别从最新和历史记录打开聊天并追问。切换新聊天开关再运行，检查会话和历史。刷新后检查暂停、恢复、搜索、筛选和删除操作。

按[分级测试](../code-standards.md#分级测试)选择受影响的场景。用[定时日记测试](../../cloudflare/test/diary-schedule.test.mjs)验证旧库升级、跨天、聊天中断与重逢、并发去重、模型失败和手动清空。用[提醒测试](../../cloudflare/test/reminder-dates.test.mjs)与[回访测试](../../cloudflare/test/quit-coach.test.mjs)确认原有触发路径。

使用隔离账号和模拟模型，在桌面和手机上从列表和日记墙进入详情。检查最近正文、长文展开和历史记录。通过「⋯」暂停，点铅笔对照添加表单，编辑名称、说明、重复日期、时间和高级选项，分别取消和保存，刷新后核对回填和暂停状态。暂停期间点「立即运行」，确认生成后直接看到正文。重复运行、编辑或清空后再打开，确认不会覆盖或重复生成。恢复任务后检查下次运行时间和站内通知，点「×」回到列表。
