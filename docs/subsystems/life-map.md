# 人生地图

从「其他 → 人生地图」或 `#life-map` 进入。[LifeMapPage](../../web/src/LifeMapPage.tsx) 读取和保存一张个人地图。[共享契约](../../shared/contracts.ts) 的 `LifeMap` 包含背景和按插旗顺序排列的小旗。进入页面不会生成目标，也不会把现有计划批量加入地图。

## 画卷与足迹

- [地图布局](../../web/src/life-map/life-map.css)沿用[工作区边距](README.md#工作区边距)，画卷保持 16∶9。窗口较矮时，向下滚动可看到画卷下缘和缩放按钮。
- [MapArt](../../web/src/life-map/MapArt.tsx) 的 `paintings` 为每个场景指定[本地底图](../../web/src/assets/life-map/)、矢量小旗和示意路线终点。水墨画「星月千岛」用朱印标记终点，另两幅用宝箱。插下第一面小旗后只绘制真实足迹。切换背景只修改 `settings.life_map_scene`，默认是「青绿山河」。
- 「星月千岛」的船边水纹随画卷缩放，开启「减少动态效果」后停用。更换底图时核对水纹与渔舟的位置，以及画卷、足迹列表和小旗详情中的红旗与金旗。
- [MapCanvas](../../web/src/life-map/MapCanvas.tsx) 用整幅画的宽高换算位置，[geometry](../../web/src/life-map/geometry.ts) 为靠边的旗杆预留显示空间。坐标在 0 到 1 之间，缩放、滚动和换设备均不改写坐标。路线按小旗 ID 升序连接，移动不重排，窄屏编号对应「我的足迹」。
- 点击画卷插旗，或点「插旗」后用方向键选位置、回车确认、Esc 取消。点击小旗或下方目标打开[详情](../../web/src/life-map/FlagDialog.tsx)，可[编辑目标](../../web/src/life-map/FlagForm.tsx)、移动位置或确认删除。

## 数据与状态

[Worker 路由](../../cloudflare/src/index.ts) 要求登录。[lifeMap.ts](../../cloudflare/src/lifeMap.ts) 用 `GET /api/life-map` 读取地图，`PUT /api/life-map/scene` 切换背景，`POST /api/life-map/flags` 新建小旗，按 ID 用 `PATCH` 修改或 `DELETE` 删除。[D1 迁移](../../cloudflare/migrations/0039_life_map.sql) 新增 `life_map_flags`、索引和任务触发器，不修改已有数据。

| 操作 | 行为 |
| --- | --- |
| 手动记录 | 标题沿用 `TASK_TITLE_LIMIT`。待达成为红旗，达成为金旗，日期按北京时间取今天或更早的一天。可编辑日期或撤销达成。 |
| 关联[看板](board.md) | 关联具体的 `tasks.id`，包括[持久计划](recurring.md)生成的某一次打卡。首次关联读取完成状态，`life_map_task_status` 随勾选和撤销同步，按实际完成时间取北京时间日期。小旗标题可独立修改。解除关联或手动删除计划后保留小旗和达成状态。 |
| 引用[个人日记](diary.md) | 达成后可选择一篇非空日记，或以达成日为默认日期写一篇，保存成功后引用。只保存条目 ID，同日多篇按 ID 区分。打开详情时读取原文生成摘录，清空后隐藏。撤销达成保留已有引用，可取消引用。 |
| 删除与导出 | 删除小旗不会改动计划或日记。`GET /api/export` 包含地图、小旗和关联信息，不包含日记正文。 |

看板刷新时，若可见的关联任务已更名或改变完成状态，地图会在结束编辑或移动后重新读取。读取失败可重试，401 由应用处理会话失效。编辑和删除提交版本号，过期写入返回 409。保存失败保留表单，记录已变化或被删除时可重新读取。新建日记和引用分两步完成，引用失败仍能从「我的日记」选回已保存的原文。

## 验证

按[分级测试](../code-standards.md#分级测试)选用[坐标与路线](../../web/test/life-map.test.mjs)和[接口、升级、计划联动与日记引用](../../cloudflare/test/life-map.test.mjs)用例。涉及迁移时执行全量回归。分别在桌面和手机上试插旗、缩放、移动、切换背景和刷新。在看板勾选关联任务后打开金旗，从同日两篇日记中选一篇，再编辑原文并核对摘录。确认取消引用和删除小旗后，原文和计划仍在。
