// The catalog and the matching code use the same topics and example questions.
export const diaryTopics = [
  {
    key: "sleep",
    label: "睡眠困扰",
    description: "多次写到失眠、熬夜、早醒或没睡好时，问问休息情况。",
    pattern: /失眠|睡不着|睡不好|没睡好|睡得不好|睡不够|熬夜|早醒/,
    line: "最近几天常提到睡不好，今天休息得怎么样？",
  },
  {
    key: "stress",
    label: "压力与担忧",
    description: "反复提到焦虑、紧张、压力大或担心时，留一个聊聊的机会。",
    pattern: /焦虑|紧张|压力(很|好|太|有点)?大|喘不过气|担心/,
    line: "这几天好像有些挂心的事，想聊聊吗？",
  },
  {
    key: "tired",
    label: "持续疲惫",
    description: "反复写到很累、疲倦或没有精力时，提醒你留点休息时间。",
    pattern: /好累|太累|很累|疲惫|疲倦|精疲力尽|没有?精力/,
    line: "最近几天常说累，今天想给自己留点空当吗？",
  },
  {
    key: "mood",
    label: "情绪低落",
    description: "多次提到难过、沮丧、烦躁或孤独时，关心你现在的感受。",
    pattern: /难过|低落|沮丧|烦躁|不开心|孤独/,
    line: "这几天心情好些了吗？想说的话，我在听。",
  },
  {
    key: "delay",
    label: "反复拖延",
    description:
      "多次写到拖延、又推迟或一直没开始时，陪你找个容易开始的小步骤。",
    pattern: /拖延|又没做|一直没开始|又推迟/,
    line: "最近有些事不容易开始，想一起找个小切口吗？",
  },
];

export const planTopics = {
  plan: {
    label: "计划逾期",
    description: "普通计划过期至少 3 天还没完成时，问你是否需要重新安排。",
    rule: "按实际截止日期判断。查看近 60 天开始的未完成普通计划，优先看重要的前 100 项，跳过手动删除的计划。",
    line: (title = "整理资料") =>
      "「" + title + "」已经过期了，还想继续吗？可以一起重新安排。",
  },
  busy: {
    label: "多项计划到期",
    description: "今天有至少 5 项普通计划到期且尚未完成时，帮你理清先后顺序。",
    rule: "按北京时间统计今天截止的未完成普通计划，包括自定义截止日。不计持久计划和手动删除项。",
    line: () => "今天有好几件事到期，要一起挑出最重要的一两件吗？",
  },
  streak: {
    label: "持久计划漏打",
    description: "同一项持久计划连续 3 天漏打时，问你是否想调整节奏。",
    rule: "按打卡换日时间检查刚结束的 3 个打卡日。仅查看进行中、这三天都有打卡任务且均未完成的目标。今天已打卡的目标不再提醒。",
    line: (title = "晨读") =>
      "「" + title + "」这几天没打卡，想一起调整一下节奏吗？",
  },
};

export const careTopics = [
  ...Object.entries(planTopics).map(([key, topic]) => ({
    ...topic,
    line: topic.line(),
    key,
    source: "plan" as const,
    defaultOn: key === "plan",
  })),
  ...diaryTopics.map((topic) => ({
    ...topic,
    source: "diary" as const,
    defaultOn: true,
    rule: "近 14 天的最近 60 篇已保存日记中，至少 3 个不同日期命中同类关键词。同一天写多篇只算一天，排除部分否定和好转表述。",
  })),
];
