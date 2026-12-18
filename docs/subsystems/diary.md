# 个人日记与多云日记

[DiaryPage](../../web/src/DiaryPage.tsx) 复用 `useDiaryNote` 管理读取、草稿和保存。个人日记使用 [Markdown 编辑器](../../web/src/DiaryMarkdownEditor.tsx)，多云日记使用纯文本输入框。[Worker 路由](../../cloudflare/src/index.ts) 分开存储两类日记，日期均不能晚于北京时间今天。

| 行为 | 个人日记                                                                  | 多云日记                                                               |
| ---- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 标识 | `personal_diary_entries.id`，同日可有多篇，改期保留原 ID                  | `mascot_notes.note_key`，每个日期一篇                                  |
| 写入 | `POST /api/diary` 新建，`PUT /api/diary/{id}` 按版本令牌编辑              | `PUT /api/assistant/diary?date=…`，版本 0 首次保存，之后按整数版本更新 |
| 浏览 | [日记列表](../../web/src/DiaryGallery.tsx)按日期、ID 倒序分页，可按月或按日筛选 | [日记墙](../../web/src/DiaryWall.tsx)按月展示正文、自动便签或活动预览 |

「我的日记」默认显示全部日记。[双层日期表盘](../../web/src/DiaryDateDial.tsx)在桌面端位于卡片左侧，在窄屏位于上方。内圈选月，外圈选日。两圈支持点击、拖动、滚轮和方向键，沿自然日历双向连续滚动。每圈的数字和[刻度](../../web/src/WatchMovement.tsx)共用转角。[镂空机芯](../../web/src/DiaryMovement.tsx)铺在整个表盘背景上，以日盘最外圈的长刻度内沿为边界，在读数区和边缘渐隐。发条盒经中心轮、三轮、四轮连接擒纵轮，擒纵叉与摆轮配合摆动。机芯仅作示意，不模拟真实走时。两圈都能带动[轮系](../../web/src/diaryGears.ts)和摆陀，定位指针保持固定。相邻轮反向转动，转速与齿数成反比。滚轮累积小数刻度，拖动跟手。快速拨动松手后按末段速度减速滑行，月盘最多续转 4 格，日盘最多 6 格，再次按下可刹停。慢拖、停住再松手或开启「减少动态效果」时直接对齐最近一格。另一圈被动校正日期时不重复驱动机芯。摆轮与游丝往复运动，开启「减少动态效果」后停止。未筛选时对准最近一篇日记的日期。选月后日盘对准该月最近一篇日记的日期，空月对准 1 日。再次点击选中日期或「查看整月」返回月列表。未来日期只显示空状态。保存后保留筛选粒度并跟随保存日期。引用日记窗口仍只提供月份选择器。

表盘通过 `GET /api/diary/dates` 读取按日期倒序排列的非空个人日记篇数，不受卡片分页影响。用圆点标记有日记的月份和日期，年份箭头跳至相邻有日记年份的最近一篇所在月。

「我的日记」沿用工作区面包屑，正文标题仅供读屏使用。[工作区](../../web/src/App.tsx)在桌面侧栏顶部放置「按月查看」，下方显示表盘所指年份的全年篇数和年份切换箭头。表盘上方不重复显示年份。顶栏右侧放置「写日记」。选中月份或日期后，顶栏显示「全部日记」以清除筛选。900 像素及以下时月份选择器移入顶栏，年份和切换箭头留在表盘中央，640 像素及以下时操作区独占第二行。切换到博客时检查顶栏仅显示博客操作，返回日记后核对筛选状态。

[节日日历的当天详情](../../web/src/life-map/DayDetails.tsx)与列表共用 `useDiaryCards`、分页和个人日记编辑器。`GET /api/diary/entries` 支持按 `date=YYYY-MM-DD` 或 `month=YYYY-MM` 筛选，两者互斥。[列表查询](../../cloudflare/src/diaryNotes.ts)按可选的 `q` 匹配非空正文中的字面文本，再按日期和 ID 倒序分页，每页 30 篇，预览保留前 360 个字符。详情中的「写日记」默认使用所选日期，修改和清空沿用「我的日记」的保存规则。

个人日记和[计划编辑器](../../web/src/TaskEditor.tsx)共用 Markdown 菜单的开合动画。按 Esc 时优先收起斜杠菜单或代码语言列表，保留编辑窗口和草稿。语言列表在收起时立即停止交互，动画结束后移除。

## 保存与冲突

[日记列表](../../web/src/DiaryGallery.tsx)按卡片数据、今天和所选月份复用分组。正文预览只在内容变化时重新解析 Markdown。计划编辑器与正文编辑器在首次打开计划时并行加载。

- [createPersonalDiary](../../cloudflare/src/diaryNotes.ts) 拒绝空白新稿。[创建请求唯一索引](../../cloudflare/migrations/0026_personal_diary_create_request.sql) 让相同 `requestId` 的重试取回已保存的条目。若首次提交未收到响应、重试前又修改了草稿，前端先核对首次提交，再按 ID 和版本更新。
- [savePersonalDiary 和 saveMascotDiaryNote](../../cloudflare/src/diaryNotes.ts) 在版本冲突时返回 409，前端保留草稿。清空已保存的正文后，该条目从列表或日记墙隐藏。

[人生地图](life-map.md)通过 `DiaryGallery` 的 `forReference` 模式选择真实的个人日记，空列表隐藏排版示例。`DiaryPage` 的 `entry` 模式直接打开某篇或新建日记，保存成功后把条目交还给小旗详情。小旗摘录、当天详情和日记列表共享 `DiaryPreview`。预览将普通文本中不带属性的 `<br>`（包括编辑器用来保留空段落的 `<br />`）显示为换行，代码中的标记照原样显示。预览不解析其他 HTML，不加载外部图片或启用链接。

## 多云日记预览

[loadDiaryDays](../../cloudflare/src/mascotDiary.ts) 同时供按月和按日读取使用。浏览日记不会请求模型。每个日期按以下顺序决定显示内容。

1. 优先使用 `mascot_notes` 中已保存的正文。空白表示用户明确清空，日记墙隐藏该日期。
2. 其次显示[定时任务或手动生成](scheduled-tasks.md)的便签，返回 `generated: true` 和版本 0。可以直接保存原文或编辑后保存。保存时[数据库触发器](../../cloudflare/migrations/0036_mascot_diary_drafts.sql)删除同日草稿，仍在运行的模型无法再写回。
3. 没有便签时，按完成计划和多云聊天生成活动预览。如果写下未聊天的便签后当天又聊了，预览也切换到真实活动，当天不再生成。已保存的正文和自动便签下方仍可展开当天活动。

## 多云记忆

[聊天扩展](../../cloudflare/src/chatExtensions.ts) 只为多云接入 [diaryExtension](../../cloudflare/src/mascotDiary.ts)。它通过 `loadDiaryContext` 按日期从新到旧读取最多 30 篇已保存的非空多云日记，合计最多 4,000 字符。[聊天上下文](chat.md#会话与上下文)空间不足时优先保留较新的内容，必要时省略日记，已保存的正文保持不变。普通聊天不加载这项记忆，个人日记、未保存的便签和活动预览也不会进入其中。

[多云历史检索](chat.md#搜索历史和确认改期)在「更多 → 系统操作 → 工具」开启后，可按日期、关键词及最多 3 种补充说法读取更早的已保存正文。个人日记默认关闭，通过助手配置中的 personalDiaryAccess 单独授权。授权后，相关个人日记片段可发送给当前多云对话模型。关闭后不再查阅，先前回复中的信息仍属于聊天历史。这项授权不改变自动写便签、普通聊天和定时任务的数据来源。

## 登录问候

[loadWelcomeDiary](../../cloudflare/src/mascotDiary.ts) 按日记墙的可见性规则，从含今天的最近 7 个北京时间自然日中选取最新的 3 篇非空正文或自动便签，每篇最多取前 240 个字符。清空的正文、被后续聊天取代的便签、活动预览和个人日记均不发送。仅[登录问候和对应预览](chat.md#助手配置与主动搭话)使用这些摘录，不改变聊天记忆。

[搭话接口](../../cloudflare/src/mascotSmallTalk.ts)在模型输入空间不足时依次移除较早的日记、近期搭话和最后一篇日记，仍用完整的近期搭话记录查重。没有日记时仍可生成问候。见[问候与输入预算测试](../../cloudflare/test/assistant.test.mjs)。

[主动关心](../../cloudflare/src/mascotCare.ts)在问候前从近 14 天已保存的多云日记及获授权的个人日记取最多 60 篇，按睡眠、压力、疲惫、心情和拖延等关键词匹配，至少 3 个不同日期命中才提问。每类在「更多 → 系统操作 → 主动感知」单独开关，按[话题目录](../../cloudflare/src/careTopics.ts)匹配。所有日记话题关闭或处于冷却期时跳过这次日记检查。匹配在 Worker 内完成，问句不带日记原文，不保存匹配片段。见[授权与开关测试](../../cloudflare/test/mascot-actions.test.mjs)。

## 验证

运行[齿轮啮合测试](../../web/test/diary-gears.test.mjs)、[日期表盘测试](../../web/test/diary-months.test.mjs)和[个人日记接口测试](../../cloudflare/test/personal-diary.test.mjs)。在桌面和手机核对同日多篇、跨月、跨年、闰日、未来日期与清除筛选。快速连续滚动两圈并反向滚动，检查数字间距和指针对齐。核对加载下一页前后的圆点和年份篇数一致。


从日记列表或节日日历点「写日记」，在输入正文前悬停两个编辑模式按钮，确认[悬停提示](README.md#悬停提示)在弹窗内可见。写入正文、保存并重新打开，核对正文和两处提示。

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[同日多篇、重试与改期](../../cloudflare/test/personal-diary.test.mjs)、[多云预览与记忆](../../cloudflare/test/mascot-diary.test.mjs)、[自动便签与保存](../../cloudflare/test/diary-schedule.test.mjs)和 [Markdown 编辑](../../web/test/diary-markdown.test.mjs)。
