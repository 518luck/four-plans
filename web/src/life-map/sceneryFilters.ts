import { regions } from "./regions.ts";
import type { Asset } from "./sky.ts";

type Group = { title: string; coverage?: string; ids: Asset[] };
const categories: { title: string; groups: Group[] }[] = [
  {
    title: "日月星辰",
    groups: [
      { title: "白天", ids: ["sunrise", "sun", "sunset"] },
      { title: "夜晚", ids: ["moon", "stars", "meteor"] },
    ],
  },
  {
    title: "天气",
    groups: [
      { title: "云", ids: ["clouds"] },
      { title: "雨", ids: ["drizzle"] },
      { title: "晴", ids: ["rainbow"] },
      { title: "雪", ids: ["flurry"] },
      { title: "雾", ids: ["mist"] },
      { title: "极端天气", ids: ["storm", "blizzard", "dust"] },
    ],
  },
  {
    title: "生灵",
    groups: [
      { title: "鸟类", ids: ["birds"] },
      { title: "昆虫", ids: ["butterfly", "firefly"] },
      { title: "花叶", ids: ["petals", "leaves"] },
      { title: "树木", ids: ["forest", "thicket"] },
      { title: "草本", ids: ["grass", "reeds"] },
    ],
  },
  {
    title: "山景",
    groups: [
      { title: "四季山色", ids: ["blossom", "green", "maple", "snow"] },
      { title: "山形", ids: ["ring", "peak", "ridge"] },
    ],
  },
  {
    title: "人文景物",
    groups: [
      { title: "山路", ids: ["winding", "bend", "pass", "grove"] },
      { title: "溪桥", ids: ["bridge"] },
      { title: "建筑", ids: ["pagoda"] },
      { title: "灯火", ids: ["lantern"] },
    ],
  },
  { title: "地域专属", groups: regions },
];

export function filterScenery(
  tabs: Record<string, string>,
  disabled: ReadonlySet<Asset>,
) {
  const visible = categories.map(({ title, groups }) => {
    const selected = groups.find((group) => group.title === tabs[title]);
    return {
      title,
      groups,
      active: selected?.title ?? "all",
      ids: selected?.ids ?? groups.flatMap((group) => group.ids),
      coverage: selected?.coverage,
    };
  });
  const shown = visible.flatMap((section) => section.ids);
  return {
    visible,
    total: shown.length,
    enabled: shown.filter((id) => !disabled.has(id)).length,
  };
}
