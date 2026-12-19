# 计划看板、搁置箱、回收站与统计

[Task 和 Board](../../shared/contracts.ts) 分别表示保存的任务和某天的看板。D1 的 `tasks` 保存任务本身，显示在哪一格由查询日期和任务状态共同决定。

## 读取与归类

[看板接口](../../cloudflare/src/board.ts)先完成每日任务补齐，再并行读取任务、持久计划、标签和提醒设置。窗口聚焦、恢复可见和定时刷新共用一次正在进行的自动读取。只有同步时间变化时，[看板状态](../../web/src/boardUpdates.ts)保留原对象，避免刷新当前工作区。手动重试和写入后的刷新仍独立执行。

[App.tsx](../../web/src/App.tsx) 的 `loadBoard` 请求 `GET /api/board`。[Worker 的 loadBoard](../../cloudflare/src/board.ts) 补齐[持久计划](recurring.md)的每日任务，再读取任务，按 [taskPlacement](../../cloudflare/src/domain.ts) 分配到四格、搁置箱、回收站或隐藏。

- [taskDeadline](../../shared/planDates.mts) 按北京时间的日历日期计算，首尾都计入。今天、三天、周、月的默认期限依次为 1、3、7、30 天。未完成的多日任务可以设置独立截止日。
- 普通任务开始后，按查询日到截止日的剩余天数分栏。剩余 8 天及以上显示在月格，4～7 天在周格，2～3 天在三天格，截止当天在今天格。只改变看板显示位置，保留原始 `bucket`、`date` 和 `deadline`。调整截止日后按新期限重新归类。
- 普通任务若属于「今天计划」或「三天计划」，且在查询日之后一两天开始，会预先显示在三天格，原始 `bucket` 和 `date` 保持不变。过期的普通任务若未完成就显示在回收站，已完成则从看板隐藏。
- 手动删除写入 `deletedAt`。[statistics](../../cloudflare/src/domain.ts) 排除手动删除的任务，但仅因逾期进入回收站的任务仍计入总数。热力图按 `completedAt` 归日，同文件的 `dayDetail` 按查询日的「今天计划」计算未完成项。

看板顶部「今日重点」与「今日进度」共用当天的 `buckets.today`。[App.tsx](../../web/src/App.tsx) 的 `todayFocus` 取第一项未完成任务，沿用 [readTasks](../../cloudflare/src/tasks.ts) 和 [BoardUpdates](../../web/src/boardUpdates.ts) 的星级降序及同星级顺序。勾选、改星和失败回滚时，重点随列表更新。看板加载后区分暂无计划和全部完成。今日进度、各格计数和[统计指标](../../web/src/StatisticsPanel.tsx)用 NumberFlow 显示数值变动。开启「减少动态效果」时直接显示更新后的数字。

## 标签管理

[迁移 0068](../../cloudflare/migrations/0068_tags.sql)把 `task_tags` 中的标签按原 ID 写入 `tags` 表，分类为计划（`plan`），保留名称、颜色、描述、创建时间和已有任务关联。博客（`blog`）与计划可以有同名标签。名称在同一账号、同一分类内按 SQLite 的 `NOCASE` 规则判重。计划导出中的 `taskTags` 只包含计划标签。

看板的 `tags` 返回两类标签。[标签管理页](../../web/src/TagManagement.tsx)额外请求 `tagRelations=1`，用 [groupTagRelations](../../web/src/tags.ts) 按标签 ID 汇总 `taskTagRelations` 和 `blogTagRelations`。计划详情按日期倒序并显示状态，文章详情按更新时间倒序，只读取带标签文章的编号、标题、更新时间和标签 ID。管理页支持按分类筛选、按名称搜索。切换分类会退出多选。

新建和编辑共用[标签表单](../../web/src/TagDialog.tsx)。管理页默认选中当前分类，在「全部标签」下默认选中计划。已有关联时必须先解除关联才能改分类。[标签接口](../../cloudflare/src/tags.ts)通过 `POST /api/tags` 新建，`PATCH /api/tags/:id` 修改，`DELETE /api/tags/:id` 或 `DELETE /api/tags` 删除。删除时在同一批次中清理关联，再删除标签。受影响的任务递增版本，包括搁置箱和回收站里的任务。[博客文章](blog.md#文章标签)保留更新时间和历史版本。

计划和博客编辑器共用[标签选择器](../../web/src/TagPicker.tsx)，只列出所属分类，用该分类新建标签。没有标签时显示「暂无标签」，有匹配项时才在列表和新建操作之间显示分隔线。可以按搜索词创建，成功后自动选中。计划和文章在保存时分别校验标签 ID 及分类。

## 写入与刷新

[聊天创建计划](../../cloudflare/src/planTools.ts)和看板表单共用 [buildTask 和 insertTask](../../cloudflare/src/tasks.ts)。工具只准备一项普通计划，拒绝过去的开始日期和已过的提醒时刻。[发送消息](../../cloudflare/src/aiChat.ts)使用同一批 D1 语句保存对话和任务，插入任务以本轮新用户消息存在为条件。模型报错或取消时不写入。成功后响应带 `createdPlanId`，[看板输入框](../../web/src/BoardChatInput.tsx)和[聊天页](../../web/src/AiChatPage.tsx)据此刷新看板。验证时从两个入口分别添加单日和周计划，刷新后核对分格、星级、备注和提醒，见[计划工具测试](../../cloudflare/test/chat-tools.test.mjs)。

[拖动预览](../../web/src/useTaskDrag.ts)在动画帧中读取最新指针坐标并移动，释放时按实际落点判定目标格。长任务列表允许浏览器跳过屏外行的布局和绘制。

1. [App.tsx](../../web/src/App.tsx) 的 `update` 提交任务版本和改动。[BoardUpdates](../../web/src/boardUpdates.ts) 将待确认改动叠加到已确认数据上。勾选和星级立即显示，换格或改期则等待服务器返回新看板后再定位。
2. [updateTask](../../cloudflare/src/tasks.ts) 校验版本，成功时递增版本并返回完整任务，冲突返回 409。移动时若未同时指定新截止日，就恢复目标格默认期限。
3. 前端按任务 ID 确认结果，失败只撤销该项改动，再刷新位置、统计和[下一条提醒](reminders.md)。保存成功但刷新失败时单独提示。
4. [restoreReviewTask](../../cloudflare/src/tasks.ts) 校验计划仍在操作来源对应的搁置箱或回收站，清除搁置和删除标记，普通计划从今天起按所选格重新计算期限。只有回收站里的计划可以通过 `purgeTrashTask` 永久删除。

[主动感知](../../cloudflare/src/mascotCare.ts)受「查看近期计划」和各话题开关控制。计划逾期至少 3 天和今天至少 5 项计划到期均按实际截止日判断，只统计未完成、未手动删除且未搁置的普通计划。后者默认关闭。见[触发测试](../../cloudflare/test/mascot-actions.test.mjs)。

多云的[改期草案](chat.md#搜索历史和确认改期)最多包含 6 项未完成、未手动删除且未搁置的普通计划，可包含过期项。用户确认后，[批量改期](../../cloudflare/src/planProposal.ts)将每项设为指定日期的单日计划并清空旧截止日，已有提醒随日期移动，提醒日期变化时重置发送标记。版本逐项增加，整批成功后刷新看板。任一任务版本或状态变化都不写入整批任务。

用户可以在[人生地图](life-map.md)关联看板中的一项任务。勾选、撤销和手动删除会同步到对应小旗。单独在地图上记录目标不会新增任务或改变看板统计。

每次采纳看板响应时，[应用](../../web/src/App.tsx)都会通知已打开的[统计页](../../web/src/StatisticsPanel.tsx)。最近 365 天视图清除单日明细缓存，指定年份视图重新读取该年统计，收到新数据后更新明细。这样即使历史任务改名没有改变看板内容和完成数，也能看到最新标题。

## 搁置箱与回收站

[搁置箱](../../web/src/PlanReviewPanel.tsx)顶部是副标题与搜索、类型筛选两行，右侧垃圾桶跨这两行。按钮保持透明，非空时在图标右上方显示总数，点击打开回收站弹窗。[桶盖](../../web/src/trash.css)在悬停或键盘聚焦时抬起，开启「减少动态效果」后保持静止。

搁置箱和回收站共用[计划列表](../../web/src/PlanReviewList.tsx)，分别保留搜索、类型、排序和本页勾选。搁置箱按搁置时间 `shelvedAt`、回收站按移入时间 `trashedAt` 将普通计划和持久目标混合倒序排列后分页。两处均按完整时间戳排序，按北京时间显示到分钟。

普通计划手动删除或从搁置箱移回时使用 `deletedAt`，自动过期时使用实际截止日的次日零点。编辑标题或备注不会改变移入时间。回收站按是否手动删除或停止区分「已删除」和「已过期」。[批量操作](../../web/src/api.ts)逐项提交版本，部分失败会提示并重新读取看板。未勾选时显示「清空回收站」，确认框使用点击时的全部回收站记录和版本，包含其他页和筛选隐藏的记录。勾选后只显示针对所选项的批量操作。单独的每日打卡不能搁置，永久删除整个持久计划时跳过重复选中的打卡。

[迁移 0062](../../cloudflare/migrations/0062_shelved_plans.sql)新增可空的 `shelved_at`，不移动已有记录。[普通计划](../../cloudflare/src/tasks.ts)可以从看板或回收站搁置。搁置清空删除标记，保留原日期、标签和提醒设置，进入 `board.shelved`，不参与统计、提醒和改期。标签详情显示「搁置箱」，历史检索和 JSON 导出保留搁置状态。移回回收站时清空搁置标记并写入删除时间。持久目标见[持久计划](recurring.md)。

## 验证

用[标签状态测试](../../web/test/tags.test.mjs)和[接口测试](../../cloudflare/test/task-tags.test.mjs)核对升级、分类判重、改分类、导出和删除。分别给计划和文章新建同名标签，保存并重开。检查两端只显示本类选项，详情显示正确关联。按分类搜索、多选后切换分类，再从「全部标签」中跨分类批量删除，确认计划、文章和未选标签保留。

用生产构建刷新看板后直接添加周计划，再刷新并先进入持久计划，返回看板后编辑周计划。两种加载顺序下，在桌面和手机上检查[计划编辑器](../../web/src/TaskEditor.tsx)顶部的标签、编辑模式、星级、提醒和关闭按钮，确认各按钮互不遮挡且可单独点击。

在统计页选中昨天，从另一个会话修改昨天已完成任务的标题，切回窗口后检查明细更新。分别在最近 365 天和指定年份视图验证。

用长列表连续拖动任务，检查预览跟手、跨格高亮、边缘滚动和 Esc 取消。刷新页面检查首屏不请求日记编辑器和戒烟图片，打开新建或编辑计划时再加载正文编辑器。明亮主题下[波形背景](../../web/src/StarSea.tsx)平时以约 30 帧每秒绘制，指针进入后最高约 60 帧，离屏时暂停。

在桌面和手机上给「今天计划」添加两项不同星级的任务。确认顶部显示高星项，调整星级后跟随列表首项。勾选重点后检查下一项，全部勾选后再撤销一项，确认重点恢复。

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[日期与截止日](../../web/test/plan-dates.test.mjs)、[并发更新和回滚](../../web/test/board-updates.test.mjs)、[看板与每日统计](../../cloudflare/test/projection.test.mjs)、[标签](../../cloudflare/test/task-tags.test.mjs)、[移入时间](../../cloudflare/test/trash-time.test.mjs)、[回收站恢复](../../cloudflare/test/api.test.mjs)、[搁置与升级](../../cloudflare/test/shelved-plans.test.mjs)和[批量操作](../../web/test/trash-purge.test.mjs)。
