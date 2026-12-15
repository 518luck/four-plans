export const lungStages = [
  {
    label: "吸烟前",
    title: "呼吸时，双肺有节律地起伏",
    description: "空气沿气管进入左右支气管，再经过越来越细的分支到达肺泡。",
  },
  {
    label: "持续吸烟",
    title: "烟雾反复刺激气道",
    description: "长期吸烟可能引起气道炎症，损伤肺泡。图中用暗斑表示受损区域。",
  },
  {
    label: "戒烟后",
    title: "呼吸可以逐渐变轻松",
    description:
      "戒烟后，咳嗽和气短可能逐渐减轻。肺气肿造成的肺泡损伤仍会存在。",
  },
];

// 进度只对应演示镜头，不映射戒烟天数或个人肺功能。
export function lungFrame(progress: number) {
  const stage = progress < 12 ? 0 : progress <= 55 ? 1 : 2;
  const exposure =
    stage === 2
      ? 1 - 0.72 * ((progress - 55) / 45)
      : Math.min(1, Math.max(0, (progress - 12) / 34));
  return { stage, exposure };
}
