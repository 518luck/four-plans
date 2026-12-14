# 健康

[导航](../../web/src/SidebarQuickRail.tsx)的「其他 → 健康」和 `#health` 由 [App](../../web/src/App.tsx) 按需打开 [HealthPage](../../web/src/HealthPage.tsx)。页面隐藏底部聊天栏，桌面并排显示三张卡片，内容宽度不足 720px 时改为单列。

## 日期与概览

以北京时间今天为默认选中日和七天窗口的结束日。点击窗口内任意一天切换详情，点击卡片上方的 [DatePicker](../../web/src/DatePicker.tsx) 可选择更早的日期。选择窗口以外的日期时，最近七天内的日期回到默认窗口，其他日期作为新窗口的结束日。点击「回到今天」或刷新页面恢复默认选择。默认选择在午夜和页面恢复可见时核对今天，已打开的编辑框保留原日期。

[weekOverview](../../web/src/health.ts) 按日期分组。未记录显示「—」，不推算缺失值。点击卡片的「记录」和已有条目共用 [HealthEditor](../../web/src/HealthEditor.tsx)。修改日期并保存后选中新日期，删除需要再次确认。

- 睡眠的日期和时间表示醒来时刻，入睡时分晚于醒来时分时归入前一晚。两者不能相同。[sleepDuration](../../web/src/health.ts) 计算间隔，不扣除夜醒时间。每个醒来日期最多一条。
- 心理状态和饮食每天可记录多次。概览显示最后一次心情和饮食条数，时间相同按 ID 升序排列。压力、影响因素、感受、饮食标签、饱腹感和随餐饮水量均可省略。夜醒次数和饮水量区分零和未填写。

## 存储与接口

[共享类型和选项](../../shared/health.ts) 由表单和 [healthRoute](../../cloudflare/src/health.ts) 使用。[Worker](../../cloudflare/src/index.ts) 先校验会话，再访问 [0056 迁移](../../cloudflare/migrations/0056_health_records.sql) 创建的独立表 `health_records`。日期、时分、类型、版本和 ID 单独存储，分类字段经校验后以 JSON 保存。日期索引用于区间读取，部分唯一索引限制同日睡眠。健康记录不进入计划导出、聊天或多云记忆。公开的服务探活接口 `GET /api/health` 保持独立。

| 方法与路径 | 行为 |
| --- | --- |
| `GET /api/health-records?end=YYYY-MM-DD` | 返回含结束日的七天记录，按日期、时间、ID 升序。省略结束日默认今天 |
| `POST /api/health-records` | 新增睡眠、心理状态或饮食记录 |
| `PUT /api/health-records/{id}` | 按原类型和版本修改，保存后版本递增 |
| `DELETE /api/health-records/{id}` | 按版本删除单条记录 |

写入成功返回 204，页面重读窗口。切换窗口取消旧请求。无效字段或未来日期返回 400，未登录返回 401 并回到登录页。版本冲突、记录已删除或睡眠日期重复返回 409，页面重读并保留编辑框。网络失败时保留输入，读取失败可重试。

## 验证

按[分级测试](../code-standards.md#分级测试)执行两端类型检查、[概览与时长测试](../../web/test/health.test.mjs)、[选择器测试](../../web/test/dropdowns.test.mjs)和[接口、读写及迁移测试](../../cloudflare/test/health.test.mjs)。运行 Worker 测试前先执行 `pnpm --dir cloudflare run pretest`。

在独立测试账号中用桌面和手机视口新建三类记录，重开编辑核对选填项和多选标签。修改后刷新，检查改期、补记、跨夜、同日多条、冲突、删除和保存失败重试。展开日期与时间面板，确认 Esc 只关闭最内层。
