import { Plug, Puzzle, Sparkles, Wrench } from "lucide-react";

export const loopCategories = {
  tool: { name: "内置工具", icon: Wrench },
  skill: { name: "Skill", icon: Sparkles },
  mcp: { name: "MCP 服务", icon: Plug },
  extension: { name: "扩展", icon: Puzzle },
};

export const loopStages = {
  context: "组装上下文",
  tools: "执行工具",
  result: "接收结果",
  answer: "回复后",
  outside: "循环外",
};

export type LoopPoint = {
  category: keyof typeof loopCategories;
  stage: keyof typeof loopStages;
  label: string;
  detail: string;
};

export const loopPoints: LoopPoint[] = [
  {
    category: "tool",
    stage: "context",
    label: "工具声明",
    detail:
      "系统按场景、开关、权限和输入预算筛选工具，随请求提供名称、用途和参数格式。此时模型只看到工具声明，查询要等到调用时才执行。",
  },
  {
    category: "skill",
    stage: "context",
    label: "Skill 目录",
    detail:
      "提示词先列出预算内可用技能的名称和描述。模型根据任务选择技能，只有读取后才能看到正文。",
  },
  {
    category: "mcp",
    stage: "context",
    label: "MCP 发现",
    detail:
      "准备对话时，系统通过 tools/list 获取已启用且有授权的 HTTP 服务的工具清单。只保留已授权且未明确标为可写的工具，供模型选择。",
  },
  {
    category: "extension",
    stage: "context",
    label: "压缩·记忆",
    detail:
      "请求模型前，系统可以把较早的对话压缩成摘要。多云对话还可以参考长期记忆和近期多云日记。",
  },
  {
    category: "tool",
    stage: "tools",
    label: "内置工具",
    detail:
      "模型提出工具名和参数。系统校验参数、检查重复请求，再执行相应操作。部分计划变更会先生成草案，确认后才生效。",
  },
  {
    category: "skill",
    stage: "tools",
    label: "Skill 调用",
    detail:
      "load_skill 读取 SKILL.md，指定 path 可再读参考文件。支持沙盒的普通聊天还可用 run_skill 执行代码，挂载技能前须在本轮读过它的指令。",
  },
  {
    category: "mcp",
    stage: "tools",
    label: "MCP 调用",
    detail:
      "模型选择已声明的 MCP 工具后，四格计划校验参数并通过 tools/call 把原始工具名和参数发给对应的远程服务。",
  },
  {
    category: "extension",
    stage: "tools",
    label: "重复检查",
    detail:
      "工具执行前，系统按工具名和参数检查同一轮的重复调用。同批重复项只执行一次，后续重复请求可能收到提醒或触发停止。",
  },
  {
    category: "tool",
    stage: "result",
    label: "工具结果",
    detail:
      "系统按调用 ID 把数据、操作结果或错误与请求配对，放进下一次模型请求。模型可以据此回复，也可以继续请求工具。",
  },
  {
    category: "skill",
    stage: "result",
    label: "Skill 内容",
    detail:
      "load_skill 返回指令或参考文件，run_skill 返回执行结果。模型在下一次判断时才能使用这些内容。读取技能不会增加工具权限。",
  },
  {
    category: "mcp",
    stage: "result",
    label: "MCP 结果",
    detail:
      "系统提取服务返回的文本，缺少文本时可把结构化结果转成文字。结果或错误作为工具消息回到上下文，模型再决定是否继续。",
  },
  {
    category: "extension",
    stage: "result",
    label: "调用摘要",
    detail:
      "普通聊天根据执行记录更新界面上的工具调用摘要。模型收到的是工具结果，界面摘要不会再发给模型。",
  },
  {
    category: "extension",
    stage: "answer",
    label: "自动标题",
    detail:
      "普通聊天首轮回复完成后，系统可另发一次模型请求生成会话标题。图中计数只统计示例主循环。",
  },
  {
    category: "extension",
    stage: "outside",
    label: "循环外扩展",
    detail:
      "这些扩展由问候、定时任务或戒烟页独立触发。它们不经过图中的模型选工具步骤。「我的日记」还需在助手配置中授权。",
  },
];
