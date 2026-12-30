// Both the settings panel and the agent use these names and permission groups.
export const boardTools = {
  read_plan_board: {
    label: "查看计划总览",
    description: "查看四格、今日重点和进度，按状态或关键词查计划、详情及标签",
    access: "read",
  },
  update_plan: {
    label: "编辑计划",
    description:
      "修改计划标题、备注、星级、所在格、日期、截止日、提醒或标签，可一次提交多项",
    access: "task",
  },
  set_plan_completion: {
    label: "完成或撤销完成",
    description: "勾选计划或恢复为未完成，包括当天的持久计划打卡",
    access: "task",
  },
  set_plan_state: {
    label: "搁置或移入回收站",
    description: "把未完成计划移入搁置箱，或把看板计划移入回收站",
    access: "task",
  },
  create_plan_tag: {
    label: "新建计划标签",
    description: "新建标签，设置名称、颜色和说明，可在同轮用于计划",
    access: "tag",
  },
  set_recurring_cutoff: {
    label: "设置每日任务过期时间",
    description: "调整持久计划每日打卡的换日时间",
    access: "cutoff",
  },
} as const;

export type BoardToolName = keyof typeof boardTools;
