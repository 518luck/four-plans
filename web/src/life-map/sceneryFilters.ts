import { regions } from "./regions.ts";
import { inSeason, type Asset } from "./sky.ts";

type Group = { title: string; coverage?: string; ids: Asset[] };
export const categories: { title: string; groups: Group[] }[] = [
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
];

export const allScenery = { category: "all", season: "all", region: "all" };

type Filters = typeof allScenery & { tabs?: Record<string, string> };
type Change =
  | { type: keyof typeof allScenery; value: string }
  | { type: "tab"; section: string; value: string }
  | { type: "reset" };

export function changeFilter(filters: Filters, change: Change): Filters {
  switch (change.type) {
    case "reset":
      return allScenery;
    case "tab":
      if (change.section === "地域专属" && filters.category === "regional") {
        return { ...filters, region: change.value };
      }
      return {
        ...filters,
        tabs: { ...filters.tabs, [change.section]: change.value },
      };
    case "category":
      return { ...allScenery, season: filters.season, category: change.value };
    case "season":
      return {
        category: filters.category,
        region: filters.region,
        season: change.value,
      };
    case "region":
      return {
        season: filters.season,
        region: change.value,
        category: change.value === "all" ? filters.category : "regional",
      };
  }
}

export function filterScenery(
  { category, season, region, tabs }: Filters,
  disabled: ReadonlySet<Asset>,
) {
  const sections: { title: string; groups: Group[] }[] = categories
    .filter(
      (section) =>
        category === "all" ||
        category === "general" ||
        category === section.title,
    )
    .map((section) => ({
      title: section.title,
      groups: section.groups
        .map((group) => ({
          ...group,
          ids: group.ids.filter(
            (id) => season === "all" || inSeason(id, Number(season)),
          ),
        }))
        .filter((group) => group.ids.length),
    }))
    .filter((section) => section.groups.length);
  if (category === "all" || category === "regional") {
    sections.push({
      title: "地域专属",
      groups: regions,
    });
  }
  const visible = sections.map(({ title, groups }) => {
    const active =
      title === "地域专属" && category === "regional" ? region : tabs?.[title];
    const selected = groups.find((group) => group.title === active);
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
