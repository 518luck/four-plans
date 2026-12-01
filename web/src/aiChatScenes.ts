import { Layers3, Target, Wind } from "lucide-react";

export const chatScenes = [
  {
    title: "理清今日重点",
    hint: "选出今天最值得做的一件事",
    prompt:
      "帮我理清今日重点，选出最值得做的一件事，并建议一个可以马上开始的步骤。",
    Icon: Target,
  },
  {
    title: "拆解一个棘手目标",
    hint: "把大目标变成能开始的小步骤",
    prompt:
      "我有一个棘手的目标想拆解。请先问我目标是什么，再帮我拆成可执行的小步骤。",
    Icon: Layers3,
  },
  {
    title: "稳住烟瘾或情绪",
    hint: "先缓一口气，找到当下能做的事",
    prompt:
      "我想稳住当下的烟瘾或情绪，请带我做一个简单的练习，再问我刚才发生了什么。",
    Icon: Wind,
  },
];
