// Both the settings panel and the agent use these names and permission groups.
export const boardTools = {
  read_plan_board: {
    label: "查看计划总览",
    description: "查看四格、今日重点和进度，按状态或关键词查计划、详情及标签",
    access: "read",
  },
  update_plan: {
    label: "编辑计划内容",
    description: "修改计划标题或 Markdown 备注",
    access: "task",
  },
  set_plan_completion: {
    label: "完成或撤销完成",
    description: "勾选计划或恢复为未完成，包括当天的持久计划打卡",
    access: "task",
  },
  set_plan_importance: {
    label: "调整计划星级",
    description: "设置 1 到 5 星，更新看板排序和今日重点",
    access: "task",
  },
  move_plan: {
    label: "移动计划",
    description: "在四格之间移动计划，也可以指定开始日期",
    access: "task",
  },
  set_plan_deadline: {
    label: "调整剩余天数",
    description: "按剩余天数或截止日期调整未完成的多日计划",
    access: "task",
  },
  set_plan_reminder: {
    label: "设置计划提醒",
    description: "设置、更改或取消飞书提醒和提前时间",
    access: "task",
  },
  create_plan_tag: {
    label: "新建计划标签",
    description: "新建标签，设置名称、颜色和说明，可在同轮用于计划",
    access: "tag",
  },
  set_plan_tags: {
    label: "设置计划标签",
    description: "添加、移除或清空计划关联的标签",
    access: "task",
  },
  shelve_plan: {
    label: "搁置计划",
    description: "将未完成的普通计划移入搁置箱",
    access: "task",
  },
  trash_plan: {
    label: "移入回收站",
    description: "将看板上的计划移入回收站，保留恢复机会",
    access: "task",
  },
  set_recurring_cutoff: {
    label: "设置每日任务过期时间",
    description: "调整持久计划每日打卡的换日时间",
    access: "cutoff",
  },
  show_plan_board: {
    label: "切换看板视图",
    description: "放大指定计划格、还原四宫格，展开或收起已完成项",
    access: "view",
  },
  refresh_daily_quote: {
    label: "刷新每日语录",
    description: "更换计划总览顶部的今日语录",
    access: "view",
  },
} as const;

export type BoardToolName = keyof typeof boardTools;
