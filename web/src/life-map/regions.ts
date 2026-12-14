import type { LifeMapPlace } from "../../../shared/contracts";
import { dayNumber } from "./geometry.ts";

export const regionalPieces = {
  canal: { label: "白墙黛瓦", description: "水巷人家，粉墙映水" },
  sampan: { label: "乌篷轻舟", description: "柳荫下，一叶小舟" },
  tea: { label: "山间茶园", description: "茶垄随山势起伏" },
  arcade: { label: "南国骑楼", description: "连廊拱窗，暖色街巷" },
  palms: { label: "椰风海岸", description: "海风拂过椰林沙湾" },
  bamboo: { label: "蜀山竹影", description: "青竹掩映雾中山色" },
  pavilion: { label: "山中茶亭", description: "飞檐木亭，倚山临溪" },
  terraces: { label: "云上梯田", description: "层层水田映着天光" },
  village: { label: "山寨吊脚楼", description: "错落木楼依坡而建" },
  dunes: { label: "大漠沙丘", description: "风吹沙丘，金色连绵" },
  passTower: { label: "边塞烽台", description: "夯土城墙绵延山脊" },
  birch: { label: "白桦林", description: "白色树干，斑驳枝影" },
  cabin: { label: "林海木屋", description: "松林深处，木屋炊烟" },
};
export type RegionalPiece = keyof typeof regionalPieces;
export function isRegional(id: string): id is RegionalPiece {
  return Object.hasOwn(regionalPieces, id);
}

export const regions: {
  title: string;
  coverage: string;
  matches: RegExp;
  ids: RegionalPiece[];
}[] = [
  {
    title: "江南",
    coverage: "浙江、上海、苏南等地",
    matches:
      /^(浙江|上海|杭州|余杭|临平|宁波|绍兴|湖州|嘉兴|温州|金华|衢州|舟山|台州|丽水|苏州|无锡|常州|南京|镇江|黄山|宣城|婺源)/,
    ids: ["canal", "sampan", "tea"],
  },
  {
    title: "岭南",
    coverage: "广东、广西、海南、港澳",
    matches:
      /^(广东|广西|海南|香港|澳门|广州|深圳|珠海|佛山|东莞|惠州|汕头|中山|南宁|桂林|海口|三亚)/,
    ids: ["arcade", "palms"],
  },
  {
    title: "川蜀",
    coverage: "四川、重庆",
    matches: /^(四川|重庆|成都|绵阳|乐山|宜宾|眉山|自贡|都江堰)/,
    ids: ["bamboo", "pavilion"],
  },
  {
    title: "云贵",
    coverage: "云南、贵州",
    matches: /^(云南|贵州|昆明|大理|丽江|贵阳|遵义|西双版纳|香格里拉)/,
    ids: ["terraces", "village"],
  },
  {
    title: "西北",
    coverage: "陕西、甘肃、青海、宁夏、新疆",
    matches:
      /^(陕西|甘肃|青海|宁夏|新疆|西安|兰州|敦煌|西宁|银川|乌鲁木齐|喀什|张掖)/,
    ids: ["dunes", "passTower"],
  },
  {
    title: "东北",
    coverage: "辽宁、吉林、黑龙江",
    matches:
      /^(辽宁|吉林|黑龙江|沈阳|大连|长春|哈尔滨|齐齐哈尔|牡丹江|延边|漠河)/,
    ids: ["birch", "cabin"],
  },
];
export const regionalIds = regions.flatMap((r) => r.ids);

export function regionFor(name: string) {
  const local = name.trim().replace(/^(江苏|安徽|江西)省?[\s·]*/, "");
  return regions.find((r) => r.matches.test(local));
}

// Use real stay boundaries, independent of the moving two-screen canvas.
export function regionalStays(places: LifeMapPlace[]) {
  const stays = places
    .map((p) => ({
      start: dayNumber(p.startOn),
      end: p.endOn ? dayNumber(p.endOn) + 1 : Infinity,
      region: regionFor(p.name),
      trip: p.kind === "旅行",
      id: p.id,
    }))
    .sort(
      (a, b) =>
        Number(b.trip) - Number(a.trip) || b.start - a.start || b.id - a.id,
    );
  const days = [...new Set(stays.flatMap((s) => [s.start, s.end]))].sort(
    (a, b) => a - b,
  );
  return days.flatMap((start, i) => {
    const current = stays.find((s) => s.start <= start && start < s.end);
    return current?.region
      ? [
          {
            start,
            end: days[i + 1],
            region: current.region,
            trip: current.trip,
          },
        ]
      : [];
  });
}
