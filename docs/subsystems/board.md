# 计划看板、搁置箱、回收站与统计

[Task 和 Board](../../shared/contracts.ts) 分别表示保存的任务和某天的看板。D1 的 `tasks` 保存任务本身，显示在哪一格由查询日期和任务状态共同决定。

[看板和统计](../../cloudflare/src/routes/board.ts)、[普通计划与回收站](../../cloudflare/src/routes/tasks.ts)、[标签](../../cloudflare/src/routes/tags.ts)各自注册 HTTP 接口。持久计划的搁置和彻底删除由[持久计划路由](../../cloudflare/src/routes/recurring.ts)处理。

[每日鼓励语](../../cloudflare/src/routes/quotes.ts)接口和聊天工具 `read_plan_board`（`quoteOnly`）只读取当天从语录接口获取的真实缓存，忽略历史内置文案。没有可用语录且接口失败时，看板留空。手动换一句时先合并连续空白。内容相同返回 409（`quote_unchanged`），上游失败或内容无效返回 502（`quote_unavailable`），都保留原语录和署名。见[语录接口测试](../../cloudflare/test/api.test.mjs)。

## 读取与归类

[看板接口](../../cloudflare/src/board.ts)先完成每日任务补齐，再并行读取任务、持久计划、标签和提醒设置。[工作区](../../web/src/App.tsx)只在计划总览、计划统计、持久计划、搁置箱、标签管理和需要关联任务的人生地图、节日日历、我的地点中[自动刷新](README.md#工作区导航与刷新)看板。只有同步时间变化时，[看板状态](../../web/src/boardUpdates.ts)保留原对象，避免刷新当前工作区。手动重试和写入后的刷新仍独立执行。

[App.tsx](../../web/src/App.tsx) 的 `loadBoard` 请求 `GET /api/board`。[Worker 的 loadBoard](../../cloudflare/src/board.ts) 补齐[持久计划](recurring.md)的每日任务，再读取任务，按 [taskPlacement](../../cloudflare/src/domain.ts) 分配到四格、搁置箱、回收站或隐藏。

- [taskDeadline](../../shared/planDates.mts) 按北京时间的日历日期计算，首尾都计入。今天、三天、周、月的默认期限依次为 1、3、7、30 天。未完成的多日任务可以设置独立截止日。
- 普通任务开始后，按查询日到截止日的剩余天数分栏。剩余 8 天及以上显示在月格，4～7 天在周格，2～3 天在三天格，截止当天在今天格。只改变看板显示位置，保留原始 `bucket`、`date` 和 `deadline`。调整截止日后按新期限重新归类。
- 普通任务若属于「今天计划」或「三天计划」，且在查询日之后一两天开始，会预先显示在三天格，原始 `bucket` 和 `date` 保持不变。过期的普通任务若未完成就显示在回收站，已完成则从看板隐藏。
- 手动删除写入 `deletedAt`。[statistics](../../cloudflare/src/domain.ts) 排除手动删除的任务，但仅因逾期进入回收站的任务仍计入总数。热力图按 `completedAt` 归日，同文件的 `dayDetail` 按查询日的「今天计划」计算未完成项。

看板顶部「今日重点」与「今日进度」共用当天的 `buckets.today`。[App.tsx](../../web/src/App.tsx) 的 `todayFocus` 取第一项未完成任务，沿用 [readTasks](../../cloudflare/src/tasks.ts) 和 [BoardUpdates](../../web/src/boardUpdates.ts) 的星级降序及同星级顺序。勾选、改星和失败回滚时，重点随列表更新。看板加载后区分暂无计划和全部完成。今日进度、各格计数和[统计指标](../../web/src/StatisticsPanel.tsx)用 NumberFlow 显示数值变动。开启「减少动态效果」时直接显示更新后的数字。

## 标签管理

[迁移 0068](../../cloudflare/migrations/0068_tags.sql)把 `task_tags` 中的标签按原 ID 写入 `tags` 表，分类为计划（`plan`），保留名称、颜色、描述、创建时间和已有任务关联。博客（`blog`）与计划可以有同名标签。标签管理和[聊天创建标签](../../cloudflare/src/boardTools.ts)都在同一账号、同一分类内按 SQLite 的 `NOCASE` 规则判重。计划导出中的 `taskTags` 只包含计划标签。

看板的 `tags` 返回两类标签。[标签管理页](../../web/src/TagManagement.tsx)额外请求 `tagRelations=1`，用 [groupTagRelations](../../web/src/tags.ts) 按标签 ID 汇总 `taskTagRelations` 和 `blogTagRelations`。计划详情按日期倒序并显示状态，文章详情按更新时间倒序，只读取带标签文章的编号、标题、更新时间和标签 ID。管理页支持按分类筛选、按名称搜索。切换分类会退出多选。

当前分类没有标签时，在工具栏下方的剩余空间居中显示彩色标签插图和分类提示。视口高度不超过 420px 时收起插图。已有标签但搜索无结果时，提示更换关键词或清空搜索。首次读取失败时保留「重新连接」。

「全部标签」「计划」「博客」共用一个 Motion 高亮背景，切换时用 220 毫秒滑到目标按钮并匹配它的宽度。分类总数用 NumberFlow 滚动更新，列表和读屏提示立即更新。[分类样式](../../web/src/task-tags.css)让高亮经过的文字随底色反转。系统开启「减少动态效果」时直接切换，强制颜色模式用下划线标识选中项。

新建和编辑共用[标签表单](../../web/src/TagDialog.tsx)。管理页默认选中当前分类，在「全部标签」下默认选中计划。已有关联时必须先解除关联才能改分类。[标签接口](../../cloudflare/src/tags.ts)通过 `POST /api/tags` 新建，`PATCH /api/tags/:id` 修改，`DELETE /api/tags/:id` 或 `DELETE /api/tags` 删除。批量删除请求上限为 1 MiB。删除时在同一批次中清理关联，再删除标签。受影响的任务递增版本，包括搁置箱和回收站里的任务。[博客文章](blog.md#文章标签)保留更新时间和历史版本。

计划和博客编辑器共用[标签选择器](../../web/src/TagPicker.tsx)，只列出所属分类，用该分类新建标签。没有标签时显示「暂无标签」，有匹配项时才在列表和新建操作之间显示分隔线。可以按搜索词创建，成功后自动选中。[changedTagIds](../../web/src/tags.ts) 只比较当前分类仍可用的标签，避免把编辑期间已删除或改分类的标签提交给服务端。未改动时省略标签字段，主动清空时传空数组。服务端仍校验标签 ID 及分类。

## 写入与刷新

[聊天创建计划](../../cloudflare/src/planTools.ts)和看板表单共用 [buildTask 和 insertTask](../../cloudflare/src/tasks.ts)。工具只准备一项普通计划，拒绝过去的开始日期和已过的提醒时刻。[发送消息](../../cloudflare/src/aiChat.ts)使用同一批 D1 语句保存对话和任务，插入任务以本轮新用户消息存在为条件。模型报错或取消时不写入。成功后响应带 `createdPlanId`，[工作区输入框](../../web/src/WorkspaceChatInput.tsx)和[聊天页](../../web/src/AiChatPage.tsx)据此刷新看板。验证时从两个入口分别添加单日和周计划，刷新后核对分格、星级、备注、标签和提醒，见[计划工具测试](../../cloudflare/test/chat-tools.test.mjs)。

[拖动预览](../../web/src/useTaskDrag.ts)在动画帧中读取最新指针坐标并移动，释放时按实际落点判定目标格。长任务列表允许浏览器跳过屏外行的布局和绘制。

1. [App.tsx](../../web/src/App.tsx) 的 `update` 提交任务版本和改动。[BoardUpdates](../../web/src/boardUpdates.ts) 将待确认改动叠加到已确认数据上。勾选和星级立即显示，换格或改期则等待服务器返回新看板后再定位。
2. [updateTask](../../cloudflare/src/tasks.ts) 校验版本，成功时递增版本并返回完整任务，冲突返回 409。拖动换格时显式提交 `deadline: ""` 清除自定义截止日，即使目标格和日期与原始记录相同也恢复默认期限。只编辑标题或备注时省略该字段，保留原截止日。
3. 前端按任务 ID 确认结果，失败只撤销该项改动，再刷新位置、统计和[下一条提醒](reminders.md)。保存成功但刷新失败时单独提示。
4. [restoreReviewTask](../../cloudflare/src/tasks.ts) 校验计划仍在操作来源对应的搁置箱或回收站，清除搁置和删除标记，普通计划从今天起按所选格重新计算期限。只有回收站里的计划可以通过 `purgeTrashTask` 永久删除。

多云的[改期草案](chat.md#搜索历史和确认改期)最多包含 6 项未完成、未手动删除且未搁置的普通计划，可包含过期项。用户确认后，[批量改期](../../cloudflare/src/planProposal.ts)将每项设为指定日期的单日计划并清空旧截止日，已有提醒随日期移动，提醒日期变化时重置发送标记。生成草案和确认时都按[实际触发时刻](reminders.md#计划提醒)校验移动后的提醒。若等待确认期间已到提醒时间，整批计划保持原状，仍可取消草案。版本逐项增加，整批成功后刷新看板。任一任务版本或状态变化都不写入整批任务。

用户可以在[人生地图](life-map.md)关联看板中的一项任务。勾选、撤销和手动删除会同步到对应小旗。单独在地图上记录目标不会新增任务或改变看板统计。

每次采纳看板响应时，[应用](../../web/src/App.tsx)都会通知已打开的[统计页](../../web/src/StatisticsPanel.tsx)。最近 365 天视图清除单日明细缓存，指定年份视图重新读取该年统计，收到新数据后更新明细。这样即使历史任务改名没有改变看板内容和完成数，也能看到最新标题。

## 聊天操作计划总览

「更多 → 能力 → 工具 → 计划总览」列出聊天中的计划工具。计划领域共 9 个工具：[shared/boardTools.ts](../../shared/boardTools.ts) 声明 `read_plan_board`（查看计划总览，只读）、`update_plan`（编辑计划）、`set_plan_completion`（完成或撤销完成）、`set_plan_state`（搁置或移入回收站）、`create_plan_tag`（新建计划标签）、`set_recurring_cutoff`（设置每日任务过期时间）；[chatTools.ts](../../cloudflare/src/chatTools.ts) 的 `read_plans`（查看近期计划）和 [planTools.ts](../../cloudflare/src/planTools.ts) 的 `create_plan`，以及 [planProposal.ts](../../cloudflare/src/planProposal.ts) 的 `propose_reschedule` 单独声明。参数定义在 [shared/boardToolParameters.ts](../../shared/boardToolParameters.ts) 和 [shared/chatToolParameters.ts](../../shared/chatToolParameters.ts)。

`read_plans` 无参数，默认开启，按看板归类读取今天和三天计划中的任务标题及完成状态，最多 6 条。`read_plan_board` 默认关闭，需同时开启 `read_plans` 和 `read_plan_board`；它复用 [loadBoard](../../cloudflare/src/board.ts) 的归类及排序，返回今日重点、进度、打卡日、换日时间和四格数量。支持 `bucket`、`keyword`、`done`、`page` 筛选与分页，每页最多 6 项，有 `nextPage` 可续查；`keyword` 匹配标题、备注和标签名。只有按 `id` 查询时才返回完整备注，`tagsOnly` 列出计划标签及 ID，`quoteOnly` 只读取今天已保存的语录（忽略历史内置文案）。`update_plan`、`set_plan_completion` 和 `set_plan_state` 只能使用本轮 `read_plan_board` 返回的计划 ID。

- 开关与权限：[prepareBoardTools](../../cloudflare/src/boardTools.ts) 按开关提供声明。`read_plan_board`、`update_plan`、`set_plan_completion`、`set_plan_state` 默认关闭；`update_plan`、`set_plan_completion`、`set_plan_state` 需同时开启 `read_plans` 和 `read_plan_board`，`read_plan_board` 自身也需同时开启两者。`create_plan_tag` 和 `set_recurring_cutoff` 也默认关闭，各自独立开关，不依赖两个读取工具。这些看板工具只在允许结合记录的用户发起对话中提供；计划工具中，定时任务只加载 `read_plans`，不能获得 `read_plan_board`、写入、标签或换日工具。关闭 `read_plans` 会同时停用 `read_plan_board`、三个 task 工具、历史检索的计划来源和改期草案；`create_plan` 与两个读取工具独立。`propose_reschedule` 仅多云对话提供，另需开启 `propose_reschedule`、`read_history` 和足够的输入空间，见[搜索历史和确认改期](chat.md#搜索历史和确认改期)。
- 编辑、勾选或撤销、搁置或移入回收站都先由工具生成待确认草案，只能使用本轮 `read_plan_board` 返回的计划 ID；调整换日时间也生成待确认草案。相同任务的修改合并，一张[确认卡](../../web/src/PlanProposalCard.tsx)最多包含 6 项，展示格名、位置、日期和实际改动。`update_plan` 可一次提交标题、备注、星级（1–5）、`bucket` 与 `date`、截止日（`deadline` 或 `remainingDays` 二选一，剩余天数含今天）、提醒和标签。只给 `bucket` 时从今天开始，只给 `date` 时保持当前计划格；改动所在格或日期会清除自定义截止日，已有提醒跟随新日期，且不能移到过去。同一轮先设提醒再改期时，提醒也跟随新的开始日。改期时明确指定的提醒日优先。修改提醒必须提供 `reminderTime`，空字符串表示关闭；`reminderDate` 省略时沿用原提醒日期或计划开始日期，`reminderAdvance` 省略时沿用原值（默认 0），已过的提醒时间会被拒绝。设置标签必须同时提供 `tagIds` 和 `mode`，`mode` 为 `add`、`remove` 或 `replace`，`replace` 配空数组清空标签。`set_plan_state` 的 `state` 为 `shelved` 或 `trashed`：搁置仅适用于未完成的普通计划，移入回收站保留恢复机会，且不能与同一任务的其他操作同时提交。`set_recurring_cutoff` 修改所有持久计划共用的换日时间，不并入 `update_plan`。
- [确认接口](../../cloudflare/src/planProposal.ts)按消息 ID 读取已保存的草案。[执行时](../../cloudflare/src/boardChanges.ts)复用看板编辑校验，复查任务版本、位置、提醒和原换日时间。D1 批量更新草案状态及对应记录。确认或取消后不能重复执行，同一会话下一轮保存成功或北京日期改变后也不能再确认；任一项计划或换日时间已变化时整批不写入。
- `create_plan_tag` 随成功回复写入，可在本轮创建计划或准备标签关联时使用；同名标签返回原 ID，不重复创建，取消后续草案不会删除新标签。`create_plan` 每轮最多新增一项普通计划，随成功回复保存，无需确认。
- 原 `show_plan_board` 和 `refresh_daily_quote` 两个视图工具已删除，聊天结果不再携带 `boardView`。助手不能放大或还原计划格、展开或收起已完成项，也不能更换今日语录；用户仍可在页面上手动操作，语录刷新接口保持不变。

见[端到端工具测试](../../cloudflare/test/board-tools.test.mjs)。手动验证时，尝试勾选两项同名计划中的一项。核对卡片位置、确认后的看板状态和重新加载的对话；确认聊天不会触发视图或语录变化，手动放大周计划并收起已完成项仍正常。

## 搁置箱与回收站

[搁置箱](../../web/src/PlanReviewPanel.tsx)顶部是副标题与搜索、类型筛选两行，右侧垃圾桶跨这两行。按钮保持透明，非空时在图标右上方显示总数，点击打开回收站弹窗。[桶盖](../../web/src/trash.css)在悬停或键盘聚焦时抬起，开启「减少动态效果」后保持静止。

搁置箱和回收站共用[计划列表](../../web/src/PlanReviewList.tsx)，分别保留搜索、类型、排序和本页勾选。搁置箱按搁置时间 `shelvedAt`、回收站按移入时间 `trashedAt` 将普通计划和持久目标混合倒序排列后分页。两处均按完整时间戳排序，按北京时间显示到分钟。[搁置箱分页](../../web/src/trash.css)与收起的气泡共用底栏。展开[工作区输入框](chat.md#对话输入栏)时，宽屏的总数和翻页按钮分列两侧，窄屏的分页显示在输入框上方。

普通计划手动删除或从搁置箱移回时使用 `deletedAt`，自动过期时使用实际截止日的次日零点。编辑标题或备注不会改变移入时间。回收站按是否手动删除或停止区分「已删除」和「已过期」。[批量操作](../../web/src/api.ts)逐项提交版本，部分失败会提示并重新读取看板。未勾选时显示「清空回收站」，确认框使用点击时的全部回收站记录和版本，包含其他页和筛选隐藏的记录。勾选后只显示针对所选项的批量操作。单独的每日打卡不能搁置，永久删除整个持久计划时跳过重复选中的打卡。

[迁移 0062](../../cloudflare/migrations/0062_shelved_plans.sql)新增可空的 `shelved_at`，不移动已有记录。[普通计划](../../cloudflare/src/tasks.ts)可以从看板或回收站搁置。搁置清空删除标记，保留原日期、标签和提醒设置，进入 `board.shelved`，不参与统计、提醒和改期。标签详情显示「搁置箱」，历史检索和 JSON 导出保留搁置状态。移回回收站时清空搁置标记并写入删除时间。持久目标见[持久计划](recurring.md)。

## 验证

用[标签状态测试](../../web/test/tags.test.mjs)和[接口测试](../../cloudflare/test/task-tags.test.mjs)核对升级、分类判重、改分类、导出和删除。分别给计划和文章新建同名标签，保存并重开。检查两端只显示本类选项，详情显示正确关联。按分类搜索、多选后切换分类，再从「全部标签」中跨分类批量删除，确认计划、文章和未选标签保留。

在桌面和手机布局下快速往返切换三个分类，检查高亮、数量与列表始终对应最后一次选择。用方向键移动焦点，再按空格或回车确认。分别检查深浅主题、空分类、跨位数计数、强制颜色和「减少动态效果」。从空分类新建标签，搜索无结果后清空搜索，再删除最后一个标签。核对列表和提示的切换，手机横屏下确认底部聊天栏不遮住提示。

用生产构建刷新看板后直接添加周计划，再刷新并先进入持久计划，返回看板后编辑周计划。两种加载顺序下，在桌面和手机上检查[计划编辑器](../../web/src/TaskEditor.tsx)顶部的标签、编辑模式、星级、提醒和关闭按钮，确认各按钮互不遮挡且可单独点击。

在统计页选中昨天，从另一个会话修改昨天已完成任务的标题，切回窗口后检查明细更新。分别在最近 365 天和指定年份视图验证。

用长列表连续拖动任务，检查预览跟手、跨格高亮、边缘滚动和 Esc 取消。刷新页面检查首屏不请求日记编辑器和戒烟图片，打开新建或编辑计划时再加载正文编辑器。明亮主题下[波形背景](../../web/src/StarSea.tsx)平时以约 30 帧每秒绘制，指针进入后最高约 60 帧，离屏时暂停。

在桌面和手机上给「今天计划」添加两项不同星级的任务。确认顶部显示高星项，调整星级后跟随列表首项。勾选重点后检查下一项，全部勾选后再撤销一项，确认重点恢复。

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[日期与截止日](../../web/test/plan-dates.test.mjs)、[并发更新和回滚](../../web/test/board-updates.test.mjs)、[看板与每日统计](../../cloudflare/test/projection.test.mjs)、[标签](../../cloudflare/test/task-tags.test.mjs)、[移入时间](../../cloudflare/test/trash-time.test.mjs)、[回收站恢复](../../cloudflare/test/api.test.mjs)、[搁置与升级](../../cloudflare/test/shelved-plans.test.mjs)和[批量操作](../../web/test/trash-purge.test.mjs)。
