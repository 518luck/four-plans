import { regions } from "./regions.ts";
import { groups } from "./scenery.ts";
import { effectGroups, inSeason, type Asset } from "./sky.ts";

export const allScenery = { category: "all", season: "all", region: "all" };

type Filters = typeof allScenery;
type Change = { type: keyof Filters; value: string } | { type: "reset" };

export function changeFilter(filters: Filters, change: Change): Filters {
  switch (change.type) {
    case "reset":
      return allScenery;
    case "category":
      return { ...filters, category: change.value, region: "all" };
    case "season":
      return { ...filters, season: change.value };
    case "region":
      return {
        ...filters,
        region: change.value,
        category: change.value === "all" ? filters.category : "regional",
      };
  }
}

export function filterScenery(
  { category, season, region }: Filters,
  disabled: ReadonlySet<Asset>,
) {
  const sections: { title: string; coverage?: string; ids: Asset[] }[] = [
    ...(category === "regional" ? [] : [...effectGroups, ...groups]),
    ...(category === "general"
      ? []
      : regions.filter((r) => region === "all" || r.title === region)),
  ];
  const visible = sections
    .map((section) => ({
      ...section,
      ids: section.ids.filter(
        (id) => season === "all" || inSeason(id, Number(season)),
      ),
    }))
    .filter((section) => section.ids.length);
  const shown = visible.flatMap((g) => g.ids);
  return {
    visible,
    total: shown.length,
    enabled: shown.filter((id) => !disabled.has(id)).length,
  };
}
