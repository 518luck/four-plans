# 戒烟记录与教练回访

从[健康导航](health.md)打开「戒烟追踪」或其子页「回访记录」，对应 `#quit` 和 `#quit-followups`。两个页面共用戒烟面板，回访页可通过面包屑返回戒烟追踪。戒烟记录独立于每日健康和健康趋势。

[QuitSmokingPanel](../../web/src/QuitSmokingPanel.tsx) 通过 [quitRoute](../../cloudflare/src/quit.ts) 管理个人设定和事件。[QuitCoachPanel](../../web/src/QuitCoachPanel.tsx) 单独通过 `/api/quit/coach` 管理救急动作和反馈。

## 记录与统计

无烟时长的时、分、秒与工资时钟共用 [ClockNumber](../../web/src/ClockNumber.tsx)，按两位数字显示。实时指标、里程碑进度和[设定刻度尺](../../web/src/interactions.tsx)使用 NumberFlow。跨分钟时秒数从 59 进位到 00，开启「减少动态效果」后保持计时并关闭滚动。

[肺部演示](../../web/src/QuitLungDemo.tsx)只出现在追踪页。它按需加载 [Three.js 肺叶与气管模型](../../web/src/quitLungScene.ts)，按[演示进度](../../web/src/quitLungTimeline.ts)依次展示吸烟前、持续吸烟和戒烟后，每 16 秒循环一次。手动定位到末尾会暂停，点击播放从头开始。血管纹理随肺叶起伏，模型以组织表面的暗斑和呼吸幅度示意变化，戒烟后保留部分受损痕迹。背景、文字和进度条沿用当前主题。演示不读写个人记录，也不跟随图集轮换。文案参考 [CDC 戒烟益处](https://www.cdc.gov/tobacco/about/benefits-of-quitting.html)和 [NHS 慢阻肺说明](https://www.nhs.uk/conditions/chronic-obstructive-pulmonary-disease-copd/)。

各阶段的提示和短文随演示进度切换。展开短文会暂停，收起后由用户继续播放。拖动、跳转或重新播放会收起短文。WebGL 不可用时保留阶段按钮和阅读入口。资料还包括 [NHLBI 呼吸系统](https://www.nhlbi.nih.gov/health/lungs/respiratory-system)、[美国肺脏协会气道黏液说明](https://www.lung.org/lung-health-diseases/warning-signs-of-lung-disease/mucus)、[Smokefree 应对烟瘾](https://smokefree.gov/challenges-when-quitting/cravings-triggers/how-manage-cravings)和[复吸后重新开始](https://smokefree.gov/challenges-when-quitting/stick-with-it/get-back-on-track)。

[图集](../../web/src/QuitWarningGallery.tsx)进入追踪页后按当前分类读取缓存和图片，临近轮换时预取下一类。登录和访问其他页面不再预取两组图片。

- 追踪页在标题行把「帮我缓一缓」「扛住了一次烟瘾」和「记录复吸」合成一组，窄屏时整组移至标题下方。未填写设定时仅显示救急入口。「扛住了一次烟瘾」和「记录复吸」共用记录弹窗，复吸时额外提示重新计时。保存失败时在弹窗中显示错误并保留输入。「重置」放在按钮组外，单独确认。
- 记录事件前须有 `quit_profiles` 设定。抵抗烟瘾只增加一条 `quit_events` 事件。复吸会在同一批写入中记录事件、更新最长时长、累计复吸次数，并从发生时刻开始新周期。
- [loadQuitSummary](../../cloudflare/src/quitSummary.ts) 从事件汇总触发场景，有设定时从设定读取累计复吸次数。删除单条事件会改变事件统计，但不会回滚设定里的周期或累计次数。
- 面板最多返回最近 200 条事件和最近 200 条救急记录。[exportQuitState](../../cloudflare/src/quit.ts) 读取完整历史。

## 救急与回访

1. [quitCoach.ts](../../cloudflare/src/quitCoach.ts) 的 `rescue` 可以在未填写设定时使用。生成动作前先检查是否需要直接返回提示。普通重复请求复用尚未到回访时间且未反馈的已生成动作。更换动作保留记录 ID 和原回访时间，[生成](../../cloudflare/src/quitAdvice.ts)失败不会覆盖原动作。
2. 回访在创建后 15 分钟到期，未反馈的记录列入待回访列表。[飞书回访](reminders.md)可独立开启。`episodeFromRow` 按救急开始后的 1 小时和 24 小时窗口核对复吸事件，窗口内的复吸记录优先于用户自报。
3. [回访记录](../../web/src/QuitCoachFollowups.tsx)顶部的「待回访」显示到期未反馈的数量，点击「填写回访」弹窗反馈烟瘾是否缓解、动作是否有帮助。`chooseStrategy` 根据近 7 天的动作反馈调整后续建议的优先级。
4. 「已回访」展示最近 200 条救急记录中已反馈的条目。满 1 小时、24 小时后可在首次填写或「已回访」中补记吸烟情况。选填项不计入待回访数量，补记不会创建复吸事件或重置计时。[回访统计](../../web/src/QuitCoachStats.tsx)单独展示全部记录的汇总结果。
5. `resetQuitCoachMemory` 清除救急记录并更新 `generation`，旧页面提交的反馈返回 409。重置整个戒烟模块时还会删除设定和事件。

## 验证

按[分级测试](../code-standards.md#分级测试)选用相关用例，包括[事件和导出](../../cloudflare/test/quit-smoking.test.mjs)、[救急生成失败](../../cloudflare/test/quit-advice.test.mjs)和[回访、时间窗口与重置](../../cloudflare/test/quit-coach.test.mjs)。

[演示时间轴测试](../../web/test/quit-lung.test.mjs)检查受损与改善的方向和各阶段的停留位置。桌面和手机上检查自动循环、暂停、拖动、阶段跳转与末尾续播。滚出视口或切到后台时暂停，低帧率下按实际可见播放时间推进，开启「减少动态效果」时不自动播放。播放中展开短文并确认进度停住，切换阶段后检查提示、文章和来源。禁用 WebGL 后，确认仍可阅读三篇短文和切换下方图集。
