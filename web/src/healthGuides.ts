import { healthGroups } from "./health.ts";
import { handbook, type HealthTopic } from "./healthLibrary.ts";
import { readingGroups, type Publication } from "./healthArticles.ts";

export interface Guide extends Publication {
  kind: HealthTopic;
  question: string;
  publisher: string;
  headings?: string[];
}

// 每个入口指定确切的机构文章及其原有章节，研究库和站内解读不参与选取。
function guide(
  kind: HealthTopic,
  question: string,
  source: string | number,
  ...headings: string[]
): Guide {
  if (typeof source === "number")
    return {
      kind,
      question,
      publisher: "国家卫健委",
      label: "国家卫健委《健康素养》 · 第 " + source + " 条",
      url: handbook,
      entry: source,
    };
  const publication = readingGroups
    .flatMap((group) => group.publications)
    .find((item) => (item.translation ?? item.label) === source);
  if (!publication) throw new Error("未找到健康指南原文 " + source);
  return {
    ...publication,
    kind,
    question,
    publisher: publication.translation
      ? source === "self-care"
        ? "美国 NIMH"
        : "美国 CDC"
      : "世界卫生组织",
    headings,
  };
}

const guides = [
  guide(
    "sleep",
    "怎样睡得好，睡多久才够？",
    "sleep",
    "怎样才能睡得更好？",
    "睡多久才够？",
    "怎么判断睡眠质量？",
  ),
  guide(
    "meal",
    "什么是健康饮食？主食、蔬果和蛋白质怎么搭配？",
    "WHO《健康饮食》",
    "世卫组织关于健康饮食的指导",
    "碳水化合物",
    "蛋白质",
    "糖",
    "盐/钠和钾",
  ),
  guide(
    "exercise",
    "成年人每周怎样安排有氧运动和力量训练？",
    "adults",
    "每周怎样安排？",
    "三种可供参考的安排",
  ),
  guide(
    "body",
    "在家量血压，怎样测得更准确？",
    "pressure",
    "在家怎么测？",
    "怎样让读数更准确？",
  ),
  guide(
    "mood",
    "平时怎样照顾自己的心理健康？",
    "self-care",
    "平时可以怎样照顾自己？",
    "什么时候该寻求专业帮助？",
  ),
  guide(
    "stress",
    "怎么识别压力，怎样缓解？",
    "WHO《压力》",
    "压力有哪些迹象？",
    "如何管理压力？",
  ),
  guide("growth", "怎样判断一条健康信息是否可信？", 53),
  guide(
    "relationship",
    "怎样和亲友保持联系、互相支持？",
    "connect",
    "从哪里开始？",
    "既能开口求助，也愿意伸手帮忙",
    "今天可以做些什么？",
  ),
  guide(
    "connection",
    "什么是归属感？社会联系怎样影响健康？",
    "social",
    "社会联系和联结感有什么区别？",
    "社区能做些什么？",
  ),
  guide("habit", "想戒烟，可以获得哪些专业帮助？", 34),
  guide(
    "environment",
    "家里怎样预防一氧化碳中毒？",
    "carbon-monoxide",
    "怎样降低风险？",
    "燃油、燃气暖炉和其他家用设备",
  ),
  guide("prevention", "怎样科学就医、看待检查结果？", 42),
];

export const guideGroups = Object.entries(healthGroups).map(
  ([name, kinds]) => ({
    name,
    guides: guides.filter((item) => kinds.includes(item.kind)),
  }),
);
