export const lungStages = [
  {
    label: "吸烟前",
    title: "吸进来的氧气怎样进入血液？",
    description:
      "吸气时，空气沿着气管和越来越细的支气管进入肺泡。肺泡外包着一层细密的毛细血管，氧气在这里进入血液，二氧化碳则随呼气离开身体。",
    tip: "想抽烟时，试着用鼻子慢慢吸气，再用嘴缓缓呼出。",
    article: {
      title: "为什么左右两边的肺长得不一样？",
      paragraphs: [
        "看一看两边肺叶之间的细沟。正面看时，画面左边是人的右肺，两道沟把它分成上、中、下三叶。另一边的左肺只有上、下两叶，内侧有一道弧形的凹陷，给心脏留出了空间。",
        "两边的肺分工相同。心脏把含氧较少的血液送到肺泡周围，血液在这里补充氧气，再回到心脏。心脏再把富含氧气的血液送往全身。",
      ],
      source: "美国国家心肺血液研究所 · 呼吸系统",
      url: "https://www.nhlbi.nih.gov/health/lungs/respiratory-system",
    },
  },
  {
    label: "持续吸烟",
    title: "为什么走同一段路，越来越容易喘？",
    description:
      "烟雾反复刺激气道，可能引起炎症，也可能损伤肺泡。即使只是爬楼或走一段上坡路，也可能比以前更费力。图中的暗斑用来示意这些损伤。",
    tip: "饭后容易想抽烟？起身收拾碗筷，再去散一会儿步。",
    article: {
      title: "早晨总想咳两声，和烟有什么关系？",
      paragraphs: [
        "气道内壁有一层薄薄的黏液，能黏住灰尘和烟雾中的颗粒。细小的纤毛不断摆动，把这些黏液往咽喉方向送。咳嗽也能帮忙把痰排出去。",
        "长期吸烟可能使气道持续发炎，咳嗽、咳痰会变得更频繁。如果咳嗽持续三周以上，或以前轻松能做的事现在让你气短，建议就医查明原因。",
      ],
      source: "英国国家医疗服务体系 · 慢阻肺",
      url: "https://www.nhs.uk/conditions/chronic-obstructive-pulmonary-disease-copd/",
    },
  },
  {
    label: "戒烟后",
    title: "戒烟后，呼吸会有哪些变化？",
    description:
      "戒烟后的几个月里，咳嗽和气短可能逐渐减轻。即使肺气肿造成的损伤仍在，戒烟也能帮助减缓慢阻肺患者肺功能下降的速度。",
    tip: "下次走熟悉的路时，留意自己在哪一段开始觉得喘。",
    article: {
      title: "没忍住抽了一支，接下来怎么办？",
      paragraphs: [
        "这支烟不会抹去你之前扛过的每一次烟瘾。先把剩下的烟收走，离开刚才抽烟的地方。现在就可以接着戒，不用等到明天。",
        "回想点烟前的几分钟。是刚吃完饭，工作卡住了，还是有人递烟？选一个最常遇到的场景，提前想好下一步。比如下次同事递烟，就说「谢谢，我在戒烟」，然后去接杯水。",
      ],
      source: "Smokefree.gov · 复吸后重新开始",
      url: "https://smokefree.gov/challenges-when-quitting/stick-with-it/get-back-on-track",
    },
  },
];

export const LUNG_CYCLE_MS = 16_000;

// 只在播放时循环，让手动定位仍能停在 100% 的戒烟后画面。
export function advanceLungProgress(progress: number, elapsedMs: number) {
  return (progress + (100 * elapsedMs) / LUNG_CYCLE_MS) % 100;
}

// 进度只对应演示镜头，不映射戒烟天数或个人肺功能。
export function lungFrame(progress: number) {
  const stage = progress < 12 ? 0 : progress <= 55 ? 1 : 2;
  const exposure =
    stage === 2
      ? 1 - 0.72 * ((progress - 55) / 45)
      : Math.min(1, Math.max(0, (progress - 12) / 34));
  return { stage, exposure };
}
