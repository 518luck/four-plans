# 攒钱

从「其他 → 攒钱」或 `#savings` 打开 [SavingsPage](../../web/src/SavingsPage.tsx)。[App](../../web/src/App.tsx) 在此页隐藏底部聊天输入和性格调试浮钮，避免遮挡金额。页面切换月份时取消旧请求，保留账本以外的工资设置和当前存款。桌面与手机共用 [SavingsEditor](../../web/src/SavingsEditor.tsx)，点击明细或存款可编辑，删除前再次确认。

## 数据与接口

[Worker](../../cloudflare/src/index.ts) 校验[登录会话](account.md)后交给 [savingsRoute](../../cloudflare/src/savings.ts)。[D1 迁移](../../cloudflare/migrations/0038_savings.sql) 只增加三张表及收支日期索引。金额以人民币整数分保存在 D1，[共享契约](../../shared/contracts.ts) 定义金额上限和收支分类。攒钱数据不进入聊天上下文和「导出计划」。

`GET /api/savings?month=YYYY-MM` 返回 [SavingsState](../../shared/contracts.ts)。省略月份时读取北京时间本月。交易日期和查询月份不得晚于今天和本月。

| 路径（相对 /api/savings） | 数据来源        | 操作                                                           |
| ------------------------- | --------------- | -------------------------------------------------------------- |
| /entries                  | savings_entries | POST 新增收入、固定或非固定支出。PUT、DELETE 在路径后加记录 ID |
| /assets                   | savings_assets  | POST 新增固定积蓄或灵活存款。PUT、DELETE 在路径后加记录 ID     |
| /salary                   | savings_salary  | POST 设置到手月薪和每月发薪日，PUT 修改，DELETE 清除           |

写入成功返回 204，前端重新读取，改期后进入记录所在月份。修改、删除需要传入读取到的版本。记录变化或已被删除时返回 409，页面重读列表，保留编辑框供核对。输入不合法返回 400。网络失败时保留草稿，读取失败可重试。会话过期返回 401，应用回到登录页。

## 计算

- [summarizeMonth](../../web/src/savings.ts) 以所选月份的全部实际记录计算收入、支出和结余。日均支出含固定支出和零支出日，本月按月初至今天的自然日数，往月按全月天数。按分四舍五入。[收支明细](../../web/src/SavingsLedger.tsx) 按日期和 ID 倒序展示。筛选只影响明细及其每日小计。
- [工资时钟](../../web/src/SalaryClock.tsx) 汇总当月分类为「工资」的收入，列出实际到账日期。仅在本月尚无工资记录时使用设置中的月薪估算，预计发薪日超出当月天数时取月末。设置和时钟都不自动记账。补记或删除工资后重新计算。
- 月薪按当月天数和每天 24 小时均摊，换算各单位时保留计算精度。今日已赚取北京时间零点至当前的完整秒数乘以每秒收入。页面换日更新，回到前台时重新核对时间。往月只显示实发金额和各单位折算值。
- [存款](../../web/src/SavingsOverview.tsx) 始终展示当前手动登记的余额，允许归零。总额为固定积蓄与灵活存款之和，收支明细不会改变余额。

## 验证

运行 `make test`，重点看[金额、月末和换日](../../web/test/savings.test.mjs)及[鉴权、旧库升级、跨月编辑和版本冲突](../../cloudflare/test/savings.test.mjs)。桌面和手机分别记一笔固定支出和一笔日常消费，展开分类验证选中状态、方向键、回车和 Esc。设置月薪后核对时钟，再录入与预计日期、金额不同的实发工资。切换月份和刷新后核对存款与明细。线上[发布检查](../../scripts/verify-cloudflare.mjs)仅验证匿名请求被拒绝。
