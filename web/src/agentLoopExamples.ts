import { productSkillName } from "../../shared/systemSkills";

type Frame = {
  node: "context" | "model" | "tools" | "result" | "answer";
  title: string;
  detail: string;
  sample: string;
};

function example(
  question: string,
  initial: Frame,
  calls: {
    request: string;
    reason: string;
    action: string;
    result: string;
    added: string;
  }[],
  answer: string,
) {
  const frames: Frame[] = [initial];
  const inputs = ["指令与提问"];
  for (const [index, call] of calls.entries()) {
    frames.push(
      {
        node: "model",
        title: `第 ${index + 1} 次模型请求`,
        detail: call.reason,
        sample: call.request,
      },
      {
        node: "tools",
        title: "系统校验并执行工具",
        detail: call.action,
        sample: call.request,
      },
      {
        node: "result",
        title: "收到工具结果",
        detail: "系统按调用 ID 匹配请求和结果。下面是这次返回的内容节选。",
        sample: call.result,
      },
    );
    inputs.push(call.added);
    frames.push({
      node: "context",
      title: "更新本轮上下文",
      detail: "把调用和结果一起加入本轮消息，重新核对输入长度，再请求模型。",
      sample: inputs.join("  +  "),
    });
  }
  frames.push(
    {
      node: "model",
      title: `第 ${calls.length + 1} 次模型请求`,
      detail: calls.length
        ? "已有信息足够回答问题。这次模型给出正文，没有再请求工具。"
        : "模型根据问题就能给出答案，没有发起工具调用。",
      sample: answer,
    },
    {
      node: "answer",
      title: "回复用户，本轮结束",
      detail: `本例共请求模型 ${calls.length + 1} 次，调用工具 ${calls.length} 次。`,
      sample: answer,
    },
  );
  return { question, frames, direct: calls.length === 0 };
}

export const examples = {
  skill: example(
    "怎么调计划星级？",
    {
      node: "context",
      title: "先提供 Skill 目录",
      detail:
        "系统把可用技能的名称和描述放进提示词，并附上工具声明。模型需要手册正文时，再请求读取。",
      sample: `${productSkillName} · 回答四格计划和多云的使用、配置和排障问题\n工具声明 · load_skill（读取技能）`,
    },
    [
      {
        request: `load_skill({ name: "${productSkillName}" })`,
        reason:
          "这是产品用法问题。模型根据技能描述，请求读取「四格计划」的说明。",
        action:
          "系统检查技能是否在本轮目录内。省略 path 时，load_skill 读取 SKILL.md 的正文。",
        result: "计划总览、创建、修改星级与确认\nreferences/plans.md",
        added: "技能说明和章节索引",
      },
      {
        request: `load_skill({ name: "${productSkillName}", path: "references/plans.md" })`,
        reason:
          "模型从索引找到计划章节，再次请求 load_skill，这次指定文件路径。",
        action:
          "系统只读取指定章节。查手册不会修改星级，也不会让模型获得修改计划的权限。",
        result: "点任务右侧的星星，在「重要程度」里选 1 到 5 星。",
        added: "计划章节",
      },
    ],
    "点任务右侧的星星，在「重要程度」里选 1 到 5 星。",
  ),
  plans: example(
    "今天的「准备项目说明」完成了吗？",
    {
      node: "context",
      title: "先提供工具声明",
      detail:
        "假设已开启「查看近期计划」且本轮允许结合个人记录。系统先提供工具用途和参数格式，暂不查询任务。",
      sample: "read_plans · 查看今天和三天计划的标题与完成状态",
    },
    [
      {
        request: "read_plans({})",
        reason: "回答需要实际完成状态。模型发出查询请求，这个工具无需参数。",
        action: "系统校验请求，按看板顺序先取今天、再取三天，合计最多 6 条。",
        result: '- 今日 · 未完成 · "准备项目说明"',
        added: "近期计划查询结果",
      },
    ],
    "今天的「准备项目说明」还没有完成。",
  ),
  direct: example(
    "把「准备项目说明」翻译成英文。",
    {
      node: "context",
      title: "读入用户问题",
      detail:
        "系统把当前问题和必要指令放入上下文。即使提供了工具声明，模型也可以直接作答。",
      sample: "待翻译的文字 · 准备项目说明",
    },
    [],
    "Prepare the project description.",
  ),
};

export type LoopExample = ReturnType<typeof example>;
