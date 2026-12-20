# 个人日记与多云日记

[DiaryPage](../../web/src/DiaryPage.tsx) 复用 `useDiaryNote` 管理读取、草稿和保存。个人日记使用 [Markdown 编辑器](../../web/src/DiaryMarkdownEditor.tsx)，多云日记使用纯文本输入框。浏览卡片和预览时不下载正文编辑器。打开已有个人日记时，正文和[编辑器脚本](../../web/src/LazyMarkdownEditor.tsx)并行加载。弹窗先聚焦容器，避免自动聚焦日期按钮而提前下载日历面板。[日记路由](../../cloudflare/src/routes/diary.ts) 分开存储两类日记，日期均不能晚于北京时间今天。

| 行为 | 个人日记                                                                  | 多云日记                                                               |
| ---- | ------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| 标识 | `personal_diary_entries.id`，同日可有多篇，改期保留原 ID                  | `mascot_notes.note_key`，每个日期一篇                                  |
| 写入 | `POST /api/diary` 新建，`PUT /api/diary/{id}` 按版本令牌编辑              | `PUT /api/assistant/diary?date=…`，版本 0 首次保存，之后按整数版本更新 |
| 浏览 | [日记列表](../../web/src/DiaryGallery.tsx)按日期、ID 倒序分页，可按月或按日筛选 | [日记墙](../../web/src/DiaryWall.tsx)按月展示正文、自动便签或活动预览 |

「我的日记」默认显示全部日记。[双层日期表盘](../../web/src/DiaryDateDial.tsx)在桌面端紧靠侧栏分隔线，右侧卡片网格占满剩余宽度。1050 像素及以下时表盘横放在卡片上方。内圈选月，外圈选日。数字和弧线上的刻度点共用转角，日月和星芒标记固定在读数位置。两圈支持点击、拖动、滚轮和方向键，沿自然日历双向连续滚动。滚轮累积小数刻度，拖动跟手。快速拨动松手后按末段速度减速滑行，月盘最多续转 4 格，日盘最多 6 格，再次按下可刹停。慢拖、停住再松手或开启「减少动态效果」时直接对齐最近一格。

[日月与星图](../../web/src/DiarySky.tsx)跟随[当前生效的主题](../../web/src/useThemePreferences.ts)。浅色显示太阳和行星，深色显示月亮和星图。手动切换主题或在「跟随系统」下切换系统外观时，表盘同步更新，保留当前筛选。

- 浅色主题下，[日景](../../web/src/diary-sky/calendar.ts)和人生地图共用[天空时钟](../../web/src/skyClock.ts)，按当前北京时间和季节估算晨昏。白昼最初和最后各五分之一分别显示日出和日落，其余时间（包括夜间）显示完整日面。表盘打开时每 30 秒对时，回到前台时立即校正。[太阳](../../web/src/diary-sky/Sun.tsx)和[行星轨道](../../web/src/diary-sky/SolarSystem.tsx)中央共用[日面影像](../../web/src/assets/sun-171.jpg)，取自 [NASA 戈达德太空飞行中心发布的 SDO 极紫外观测图](https://commons.wikimedia.org/wiki/File:X5.4_solar_flare_seen_by_SDO_in_171_%C3%85_extreme_ultraviolet_light.jpg)。原图只拍到一面，沿三个方向投射纹理来模拟完整球面，降低高光和光晕亮度。两处太阳共用每帧的日面，晨昏只调整主太阳的色调和高度，保留山影与水面反光。
- 深色主题下，按日盘日期用浏览器的中国农历换算农历日，识别数字和中文日名。主月球使用 [NASA CGI Moon Kit](https://science.nasa.gov/svs/cgi-moon-kit/) 的[全球月面贴图](../../web/src/assets/moon-map.jpg)。切换日期时按球面受光角度计算明暗渐变，阴影不跟随月面自转。[月盘标记](../../web/src/diary-sky/Moon.tsx)同步盈亏，初一、初八、十五、廿三分别对应新月、上弦、满月和下弦。外侧小月亮标示八种月相。
- [星图](../../web/src/diary-sky/StarChart.tsx)按公历月份从[十二组星群和星系](../../web/src/diary-sky/constellations.ts)中连续展示四组，每月移动一组，跨年循环。月相与星位均为艺术示意，无需定位或请求天文数据。
- [太阳和月球](../../web/src/diary-sky/RotatingGlobe.tsx)共用[球面投影](../../web/src/diary-sky/globeProjection.ts)，以 40 秒一圈的演示速度自转，离开视口或切到后台时暂停。主动拨动任意一圈会带动星轨，不改变自转速度。开启「减少动态效果」后关闭日月自转、行星公转、星光闪烁和星图过渡，读数和图案仍随时间及选择更新。

未筛选时对准最近一篇日记的日期。选月后日盘对准该月最近一篇日记的日期，空月对准 1 日。再次点击选中日期可返回月列表。点击「今天」会中止双盘滑行，按北京时间筛选当天的日记。未来日期只显示空状态。保存后保留筛选粒度并跟随保存日期。引用日记窗口仍只提供月份选择器。

表盘通过 `GET /api/diary/dates` 读取按日期倒序排列的非空个人日记篇数，不受卡片分页影响。实心圆点标记有日记的月份和日期。篇数按钮显示整月总数，按天查看时仍统计整月。点击后停止滑行并查看该月全部日记。加载中或读取失败时显示「—」。年份箭头跳至相邻有日记年份的最近一篇所在月。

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

[聊天扩展](../../cloudflare/src/chatExtensions.ts) 只为多云接入 [diaryExtension](../../cloudflare/src/mascotDiary.ts)。用户在[记忆与感知](../../web/src/MascotMemoryPanel.tsx)填写的偏好和经历排在日记前面，清空该字段不影响日记和历史消息。扩展通过 `loadDiaryContext` 按日期从新到旧读取最多 30 篇已保存的非空多云日记，去掉首尾空白后合计最多 4,000 字符。多云记忆、历史检索与个人日记列表共用 [trimmedDiaryContent](../../cloudflare/src/diaryNotes.ts) 判断空白，换行、制表符和全角空格也会被识别。[聊天上下文](chat.md#会话与上下文)空间不足时优先保留较新的内容，必要时省略日记，已保存的正文保持不变。普通聊天不加载这项记忆，个人日记、未保存的便签和活动预览也不会进入其中。

[多云历史检索](chat.md#搜索历史和确认改期)在「更多 → 系统操作 → 工具」开启后，可按日期、关键词及最多 3 种补充说法读取更早的已保存正文。个人日记默认关闭，通过助手配置中的 personalDiaryAccess 单独授权。授权后，相关个人日记片段可发送给当前多云对话模型。关闭后不再查阅，先前回复中的信息仍属于聊天历史。这项授权不改变自动写便签、普通聊天和定时任务的数据来源。

## 登录问候

[loadWelcomeDiary](../../cloudflare/src/mascotDiary.ts) 按日记墙的可见性规则，从含今天的最近 7 个北京时间自然日中选取最新的 3 篇非空正文或自动便签，每篇最多取前 240 个字符。清空的正文、被后续聊天取代的便签、活动预览和个人日记均不发送。[登录问候、对应预览和主动关心](chat.md#助手配置与主动搭话)共用这些摘录，关闭「多云日记」来源后均不读取，不改变聊天记忆。

[搭话接口](../../cloudflare/src/mascotSmallTalk.ts)在模型输入空间不足时优先缩减关心记录，保留一条后依次移除较早的日记、近期搭话、最后一篇日记和最后一条关心记录，仍用完整的近期搭话记录查重。没有日记时仍可生成问候。见[问候与输入预算测试](../../cloudflare/test/assistant.test.mjs)。

[主动关心](../../cloudflare/src/mascotCare.ts)默认不读个人日记。即便已授权助手在对话中查询，也要在「记忆与感知」单独打开「我的日记」，才会在允许关心时将近 7 天最新 3 篇非空个人日记的日期和开头最多 240 个字符交给模型。取消助手查阅授权也会关闭此开关。搭话流程不写入日记或手写记忆。见[授权与开关测试](../../cloudflare/test/mascot-actions.test.mjs)。

## 验证

运行[时段、月相与星图测试](../../web/test/diary-dial.test.mjs)、[日期换算测试](../../web/test/diary-months.test.mjs)、[天空时钟测试](../../web/test/life-map-sky.test.mjs)和[个人日记接口测试](../../cloudflare/test/personal-diary.test.mjs)。在桌面和手机核对同日多篇、跨月、跨年、闰日、未来日期与清除筛选。快速连续滚动两圈并反向滚动，检查数字与标记对齐。核对加载下一页前后的圆点和年份篇数一致。分别模拟晨间、正午、傍晚和夜间，手动切换主题和切换系统外观，核对浅色始终显示太阳、深色始终显示月亮，日期筛选保持不变。检查两处日面同步自转，开启「减少动态效果」后都静止。深色主题下在同月切换日期，再从十二月切到一月，核对月相与星图分别跟随日盘和月盘。


从日记列表或节日日历点「写日记」，在输入正文前悬停两个编辑模式按钮，确认[悬停提示](README.md#悬停提示)在弹窗内可见。写入正文、保存并重新打开，核对正文和两处提示。

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[同日多篇、重试与改期](../../cloudflare/test/personal-diary.test.mjs)、[多云预览与记忆](../../cloudflare/test/mascot-diary.test.mjs)、[自动便签与保存](../../cloudflare/test/diary-schedule.test.mjs)和 [Markdown 编辑](../../web/test/diary-markdown.test.mjs)。
