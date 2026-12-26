# 戒烟记录与教练回访

从[健康导航](health.md)打开「戒烟追踪」或其子页「回访记录」，对应 `#quit` 和 `#quit-followups`。两个页面共用戒烟面板，回访页可通过面包屑返回戒烟追踪。戒烟记录独立于每日健康和健康趋势。

[QuitSmokingPanel](../../web/src/QuitSmokingPanel.tsx) 通过 [戒烟路由](../../cloudflare/src/routes/quit.ts) 管理个人设定和事件，校验与写入由 [quit.ts](../../cloudflare/src/quit.ts) 处理。单独选择模型和设置全局默认使用[默认模型接口](../../cloudflare/src/defaultModels.ts)，开关与试运行使用[戒烟建议设置接口](../../cloudflare/src/routes/advice.ts)。[QuitCoachPanel](../../web/src/QuitCoachPanel.tsx) 单独通过 `/api/quit/coach` 管理救急动作和反馈。

## 戒烟劝告的模型与开关

[清醒提醒](../../web/src/QuitAdviceCard.tsx)和「帮我缓一缓」「换个方法」共用[AI 戒烟劝告](../../web/src/QuitAdviceExtension.tsx)。开关和「测试生成」在「AI 聊天 → 更多 → 扩展与自动化 → 扩展」的「用户扩展」分组内。清醒提醒和救急提示里的「劝告设置」可直达该标签。点卡片上的模型名或「选择模型」打开「个人设置 → 模型供应商 → 模型分配」。默认关闭，选择模型或设置全局默认不会自动开启。手动切换开关时立即保存，保存失败保留原状态。开启后，进入戒烟追踪会向所选模型发送戒烟统计，页面可见时每 5 分钟更新劝告。生成救急动作时会发送诱因、补充说明和近期建议。「测试生成」旁显示已应用的戒烟模型。测试会把戒烟统计发给该模型，保持开关原状态，不应用尚未提交的模型选择。

[戒烟模型选择](../../cloudflare/src/quitAdvice.ts)在 `quit_advice_settings` 中用空的 `providerId` 和 `model` 表示「跟随默认模型」。每次生成时重新读取[全局默认模型](../../cloudflare/src/assistant.ts)。在[模型分配](../../web/src/DefaultModelPanel.tsx)中打开「戒烟劝告」右侧的下拉框，选择文本模型即保存。单独指定模型时无需配置全局默认。只指定供应商时，[下拉框和测试生成](../../web/src/aiChatModels.ts)都显示该供应商的默认模型。选「跟随默认」或重新点「设置全局默认」后会清除单独设置，重新使用全局默认模型，开关保持不变。关闭功能或所选模型不可用时，追踪页停止自动请求。「清醒提醒」只保留标题、「劝告设置」和「收藏夹」，不显示配置说明，也不预留正文空间。模型生成失败时显示错误并提供重试。收藏夹和手动添加的内容仍可使用。

## 记录与统计

无烟时长的时、分、秒与工资时钟共用 [ClockNumber](../../web/src/ClockNumber.tsx)，按两位数字显示。实时指标、里程碑进度和[设定刻度尺](../../web/src/interactions.tsx)使用 NumberFlow。跨分钟时秒数从 59 进位到 00，开启「减少动态效果」后保持计时并关闭滚动。

- 追踪页在标题行把「帮我缓一缓」「扛住了一次烟瘾」和「记录复吸」合成一组，窄屏时整组移至标题下方。未填写设定时仅显示救急入口。「扛住了一次烟瘾」和「记录复吸」共用记录弹窗，复吸时额外提示重新计时。保存失败时在弹窗中显示错误并保留输入。「重置」放在按钮组外，单独确认。
- [设定表单](../../web/src/QuitSmokingPanel.tsx)按北京时间显示到分钟。保存时若未改动自定义开始时间，沿用原始时间戳的秒和毫秒。修改时间后才按选择的分钟重新计时。
- 记录事件前须有 `quit_profiles` 设定。抵抗烟瘾只增加一条 `quit_events` 事件。复吸会在同一批写入中记录事件、更新最长时长、累计复吸次数，并从发生时刻开始新周期。
- [loadQuitSummary](../../cloudflare/src/quitSummary.ts) 从事件汇总触发场景，有设定时从设定读取累计复吸次数。删除单条事件会改变事件统计，但不会回滚设定里的周期或累计次数。
- 面板最多返回最近 200 条事件和最近 200 条救急记录。[exportQuitState](../../cloudflare/src/quit.ts) 读取完整历史。

## 肺部演示与图集

窄屏上方的劝告在[加载与显示正文时](../../web/src/quit-smoking.css)都保留两到三行高度，减少下方插图和表单的移动。较长的正文仍能自动换行。

[肺部演示](../../web/src/QuitLungDemo.tsx)只出现在追踪页。它按需加载 [Three.js 肺叶与气管模型](../../web/src/quitLungScene.ts)，按[演示进度](../../web/src/quitLungTimeline.ts)依次展示吸烟前、持续吸烟和戒烟后，每 16 秒循环一次。手动定位到末尾会暂停，点击播放从头开始。血管纹理随肺叶起伏，模型以组织表面的暗斑和呼吸幅度示意变化，戒烟后保留部分受损痕迹。背景、文字和进度条沿用当前主题。演示不读写个人记录，也不跟随图集轮换。文案参考 [CDC 戒烟益处](https://www.cdc.gov/tobacco/about/benefits-of-quitting.html)和 [NHS 慢阻肺说明](https://www.nhs.uk/conditions/chronic-obstructive-pulmonary-disease-copd/)。

各阶段的提示和短文随演示进度切换。展开短文会暂停，收起后由用户继续播放。拖动、跳转或重新播放会收起短文。WebGL 不可用时保留阶段按钮和阅读入口。资料还包括 [NHLBI 呼吸系统](https://www.nhlbi.nih.gov/health/lungs/respiratory-system)、[美国肺脏协会气道黏液说明](https://www.lung.org/lung-health-diseases/warning-signs-of-lung-disease/mucus)、[Smokefree 应对烟瘾](https://smokefree.gov/challenges-when-quitting/cravings-triggers/how-manage-cravings)和[复吸后重新开始](https://smokefree.gov/challenges-when-quitting/stick-with-it/get-back-on-track)。

进入「戒烟追踪」时，[App](../../web/src/App.tsx) 同时请求页面脚本和[肺部首帧](../../web/src/assets/quit-lung.avif)。面板再并行加载个人记录、当前分类的首排缩略图和 3D 模块。首帧取自 `createLungScene` 在进度 0 的正面画面，透明画布为 648 × 624，保持相机取景比例。模型完成绘制后接替首帧。登录、其他页面和直接访问「回访记录」不加载这些图片。

[图集](../../web/src/QuitWarningGallery.tsx)按分类读取[批次缓存](../../web/src/quitWarningCache.ts)。没有缓存时先显示四张站内图片，按真实档案编号排除这四张，再从[图库接口](../../cloudflare/src/quitWarnings.ts)补齐到八张，保留已显示的卡片和滚动位置。之后仍从 Wikimedia 随机选图，五分钟内可复用上次的批次。每分钟轮换分类，剩余半分钟时预取下一类的清单和前几张缩略图。手动切换与预取共用请求。清单加载失败时保留已有卡片。

宽屏先取四张、窄屏先取两张，其余卡片接近横向可视区域时单独加载。点击预览才通过原有图片代理读取大图，加载期间或失败时保留缩略图。新档案没有缩略图或缩略图加载失败时，该卡片直接使用代理。当前[站内缩略图](../../web/public/quit-thumbnails/)来自公开的 Wikimedia 档案，等比缩放到 512 × 640 以内并转为 AVIF，动图用首帧。[来源与授权](../../web/public/quit-thumbnail-credits.txt)按文件名记录。更新时使用 `wm-页面编号.文件内容 SHA-256 前十位.avif`，替换旧文件并更新署名。[静态缓存规则](../../web/public/_headers)对带内容指纹的缩略图、演示首帧和相关构建文件设置一年缓存，不改变个人数据和图片代理的访问规则。

[图库接口](../../cloudflare/src/quitWarnings.ts)用 `quit.gallery_source_failed` 记录失败来源的序号和原因。HTTP 失败和 HTTP 200 的 Wikimedia 业务错误均保留脱敏后的错误原文及请求编号，见[应用日志](README.md#应用日志)。没有可用图片时，首个来源的失败由 [API 统一记录](README.md#应用日志)，不再重复告警。所有来源均成功返回但没有可用图片时，失败原因为 `empty_gallery`。

## 救急与回访

1. [quitCoach.ts](../../cloudflare/src/quitCoach.ts) 的 `rescue` 可以在未填写设定时使用。生成动作前先检查是否需要直接返回提示。普通重复请求复用尚未到回访时间且未反馈的已生成动作。更换动作保留记录 ID 和原回访时间，[生成](../../cloudflare/src/quitAdvice.ts)失败不会覆盖原动作。
2. 回访在创建后 15 分钟到期，未反馈的记录列入待回访列表。[飞书回访](reminders.md)可独立开启。`episodeFromRow` 按救急开始后的 1 小时和 24 小时窗口核对复吸事件，窗口内的复吸记录优先于用户自报。
3. [回访记录](../../web/src/QuitCoachFollowups.tsx)顶部的「待回访」显示到期未反馈的数量，点击「填写回访」弹窗反馈烟瘾是否缓解、动作是否有帮助。`chooseStrategy` 根据近 7 天的动作反馈调整后续建议的优先级。
4. 「已回访」展示最近 200 条救急记录中已反馈的条目。满 1 小时、24 小时后可在首次填写或「已回访」中补记吸烟情况。选填项不计入待回访数量，补记不会创建复吸事件或重置计时。[回访统计](../../web/src/QuitCoachStats.tsx)单独展示全部记录的汇总结果。
5. `resetQuitCoachMemory` 清除救急记录并更新 `generation`，旧页面提交的反馈返回 409。重置整个戒烟模块时还会删除设定和事件。

## 验证

在桌面和手机上从清醒提醒、救急提示分别进入扩展。搜索「清醒提醒」应只剩 AI 戒烟劝告卡片。关闭时测试生成，确认开关保持关闭。开启后返回戒烟页，确认重新读取启用状态并请求提醒。无可用模型时可关闭、不可开启，点击「选择模型」可进入模型分配页。

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[事件和导出](../../cloudflare/test/quit-smoking.test.mjs)、[戒烟劝告开关、默认模型切换、独立绑定与救急生成失败](../../cloudflare/test/quit-advice.test.mjs)和[回访、时间窗口与重置](../../cloudflare/test/quit-coach.test.mjs)。

[演示时间轴测试](../../web/test/quit-lung.test.mjs)检查受损与改善的方向和各阶段的停留位置。桌面和手机上检查自动循环、暂停、拖动、阶段跳转与末尾续播。滚出视口或切到后台时暂停，低帧率下按实际可见播放时间推进，开启「减少动态效果」时不自动播放。播放中展开短文并确认进度停住，切换阶段后检查提示、文章和来源。禁用 WebGL 后，确认仍可阅读三篇短文和切换下方图集。

[图集测试](../../web/test/quit-gallery.test.mjs)检查首排资源、文件指纹、署名、请求复用、去重和失败后重试。[图库接口测试](../../cloudflare/test/quit-warnings.test.mjs)检查分类、排除列表、登录和代理。空缓存下分别延迟个人记录、3D 脚本、图库清单、单张缩略图和预览大图，确认首帧与首排可独立显示，打开大图前不请求已有缩略图的远程图片。检查手机横滑、预览期间暂停轮换、快速切换、离开后返回、缓存命中和已过期的轮换时间。
