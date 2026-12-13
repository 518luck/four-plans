# 子系统设计参考文档

按要修改的行为选择设计页，再沿页面中的链接核对源码和测试。前端和 Worker 共用 [TypeScript 契约](../../shared/contracts.ts)，HTTP 与定时处理入口在 [Worker](../../cloudflare/src/index.ts)。

| 子系统        | 设计页与适用范围                                    |
| ------------- | --------------------------------------------------- |
| 账号与会话    | [首次设置、登录、资料与会话失效](account.md)        |
| 计划看板      | [任务位置、乐观更新、回收站与统计](board.md)        |
| 持久计划      | [每日任务生成、换日、打卡与恢复](recurring.md)      |
| 飞书提醒      | [计划提醒和戒烟回访的触发与发送](reminders.md)      |
| 定时任务      | [自动发送聊天消息、运行记录、通知和多云日记](scheduled-tasks.md) |
| AI 聊天与多云 | [会话选择、上下文、流式回复与取消](chat.md)         |
| 日记          | [个人日记、多云日记与记忆](diary.md)                |
| 人生地图      | [插旗、目标达成与引用个人日记](life-map.md)        |
| 戒烟          | [事件、救急记录与回访状态](quit.md)                 |
| 攒钱          | [收支、工资时钟与存款](savings.md)                  |
| 运行与部署    | [Cloudflare 部署、迁移和线上验证](../CLOUDFLARE.md) |

各设计页的「验证」列出可选的回归用例和手动场景。按[分级测试](../code-standards.md#分级测试)选择本次受影响的部分，覆盖相关调用方。

## 工作区边距

[工作区样式](../../web/src/styles.css)用 `--workspace-gutter` 控制左右留白，`--workspace-content-width` 限制内容最大宽度。各页顶部用 `--workspace-section-top` 留出 20px。底部按输入栏、浮动按钮和设备安全区留出操作空间。[聊天消息和输入栏](chat.md#对话输入栏)保留独立的阅读宽度。

在桌面和手机上切换计划总览、个人设置、人生地图、多云日记、助手配置和「更多」。检查标题、分隔线和卡片的左右边界，开启常驻滚动条后再切换长短页面，确认内容不会横移。

## 共用的折叠区和下拉框

- 页内折叠区使用 [Collapsible](../../web/src/components/ui/collapsible.tsx)。面板负责按实际内容高度过渡，间距放在面板内部，避免开合时相邻内容跳动。需要保留编辑状态的内容可用 `keepMounted`。
- 普通单选使用 [SelectField](../../web/src/SelectField.tsx)，分组选择使用 [Select](../../web/src/components/ui/select.tsx)。[操作菜单](../../web/src/components/ui/dropdown-menu.tsx)、[弹出面板](../../web/src/components/ui/popover.tsx)和[模型自动补全](../../web/src/LlmBindingFields.tsx)共享 [styles.css](../../web/src/styles.css) 的 `popup-motion`，由 Base UI 提供实际弹出方向和开合状态。
- 日期、月份、日期时间和单独时分统一用 [DatePicker](../../web/src/DatePicker.tsx)，通过 `type` 切换 `date`、`month`、`datetime` 和 `time`。选择面板由 [RC Picker](https://github.com/react-component/picker) 提供，使用 Luxon 按北京时间处理，保留各表单的输入格式与日期范围。日记标题和单独时分用按钮触发同一弹层。颜色选择参照[标签编辑器](../../web/src/TaskTagDialog.tsx)的 `HexColorPicker`。
- 在[攒钱](savings.md)和[日记](diary.md)中切换年份和月份，检查未来日期禁选、闰年二月、返回本月和编辑改期后的显示。新建持久计划后立即打开日期，正文加载完成时弹层应保持打开。手输无效日期和早于开始日期的截止日，确认无法提交。用 Alt + ↓ 打开面板，方向键移动，回车选择，Esc 仅收起最内层。
- [下拉框测试](../../web/test/dropdowns.test.mjs)检查 JSX 中的原生下拉框和输入框的日期、时间、颜色选择类型。在 AI 聊天输入栏分别展开角色和模型菜单，确认选中项有标记，方向键可移动焦点，回车选中，Esc 关闭并保留原值。
- 在[定时聊天和多云日记](scheduled-tasks.md)、[每日任务过期设置](../../web/src/RecurringCutoffSettings.tsx)中展开时间选择器。确认两列都能看到当前值，Tab 切换列，方向键移动焦点，回车选中。点「完成」或按 Esc 只收起时间弹层，单独保存表单后刷新，核对时分。
- 在聊天侧栏连续切换「助手」，检查箭头和下方「更多」的位置。再从看板底部打开「更多输入选项」，在计划编辑器的「飞书提醒」内打开「提前提醒」，确认按 Esc 只关闭最内层。开启系统「减少动态效果」后重复操作，开合应立即完成。

## 已有方案和验证记录

- [AI 聊天「轨迹」1:1 还原计划](../AI-CHAT-TRAJECTORY-PLAN.md)记录 DeepSeek Harness 源码核对、事件采集、回放与验收样本。当前聊天行为见[聊天](chat.md)。
- [多云日记与角色解耦实施计划](../PI-ASSISTANT-PLAN.md)含设计提案和待确认项。当前行为见[聊天](chat.md)和[日记](diary.md)。
- [项目验证记录](../VERIFICATION.md)保留历次手动操作和截图，部分内容对应早期 Go / SQLite 实现。当前验收命令见[代码规范](../code-standards.md)。

## 维护参考文档

每页说明职责边界、权威数据来源、主要运行路径、状态转换、约束、失败行为和验证命令。链接到源文件并标明关键符号。跨模块的同一规则只在一处维护，其他页面链接引用。把提案与当前行为分开记录。

职责、接口、状态、兼容性或失败处理发生变化时，在同一提交中更新对应页面。只改变内部实现时，保持链接和符号有效即可。

## 审查变更

1. 从实际入口追踪受影响的子系统，核对基准版本与待审版本的调用方、读写路径和状态变化。
2. 对照设计页与实现，检查变更后的契约、源码链接和测试是否一致。
3. 核对运行证据能否证明所述行为，按[验收要求](../code-standards.md)报告结果和未验证项。
