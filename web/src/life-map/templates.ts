import { clamp } from "./geometry.ts";

// Normalized route knots [horizontal position, depth offset] and peaks
// [position, half-width, height]. Negative heights are in front of the road.
type Scene = {
  label: string;
  bends: [number, number][];
  peaks: [number, number, number][];
};
export const scenes = {
  valley: {
    label: "山谷",
    bends: [
      [0.2, 0.05],
      [0.46, -0.07],
      [0.68, -0.04],
      [0.82, 0.04],
    ],
    peaks: [
      [0.18, 0.44, 0.34],
      [0.72, 0.49, 0.27],
      [0.48, 0.31, -0.14],
    ],
  },
  climb: {
    label: "盘山",
    bends: [
      [0.19, 0.04],
      [0.55, 0.09],
      [0.38, -0.05],
      [0.66, -0.12],
      [0.88, -0.06],
    ],
    peaks: [
      [0.24, 0.55, 0.39],
      [0.72, 0.38, 0.22],
      [0.76, 0.43, -0.19],
    ],
  },
  loop: {
    label: "绕山",
    bends: [
      [0.12, -0.035],
      [0.32, 0.09],
      [0.56, 0.12],
      [0.8, 0.05],
      [0.9, -0.04],
    ],
    peaks: [
      [0.48, 0.55, 0.39],
      [0.34, 0.36, 0.25],
      [0.87, 0.3, -0.12],
    ],
  },
  pass: {
    label: "山口",
    bends: [
      [0.18, 0.025],
      [0.42, -0.07],
      [0.57, -0.14],
      [0.71, -0.08],
      [0.86, 0.01],
    ],
    peaks: [
      [0.23, 0.34, 0.31],
      [0.81, 0.36, 0.38],
      [0.67, 0.31, -0.11],
    ],
  },
  rolling: {
    label: "丘陵",
    bends: [
      [0.16, -0.03],
      [0.32, 0.02],
      [0.54, 0.045],
      [0.77, -0.025],
    ],
    peaks: [
      [0.21, 0.5, 0.16],
      [0.65, 0.45, 0.19],
      [0.86, 0.35, 0.13],
      [0.34, 0.4, -0.09],
    ],
  },
  gorge: {
    label: "峡谷",
    bends: [
      [0.22, 0.08],
      [0.46, 0.05],
      [0.56, -0.07],
      [0.78, -0.09],
    ],
    peaks: [
      [0.12, 0.34, 0.4],
      [0.31, 0.27, 0.28],
      [0.83, 0.35, 0.42],
      [0.6, 0.38, -0.2],
    ],
  },
} satisfies Record<string, Scene>;
export type Template = "auto" | keyof typeof scenes;
export const templateOptions: { value: Template; label: string }[] = [
  { value: "auto", label: "自动搭配" },
  ...(Object.keys(scenes) as (keyof typeof scenes)[]).map((value) => ({
    value,
    label: scenes[value].label,
  })),
] as const;

export function routeScene(
  choice: Template,
  width: number,
  slope: number,
  key: number,
): Scene {
  if (choice !== "auto") return scenes[choice];
  if (width < 120) return scenes.rolling;
  if (Math.abs(slope) > 0.21) return key % 2 ? scenes.climb : scenes.gorge;
  return [scenes.valley, scenes.pass, scenes.loop, scenes.rolling][
    Math.abs(key) % 4
  ];
}

export function routeNodes(
  scene: Scene,
  x: number,
  y: number,
  end: number,
  z: number,
  H: number,
) {
  const width = end - x;
  const nodes = [[x, y]];
  if (width > 38) {
    const depth = Math.min(H, width * 1.65);
    for (const [u, v] of scene.bends) {
      const baseline = y + (z - y) * u;
      const offset = z > y && scene === scenes.climb ? -v : v;
      nodes.push([
        x + width * u,
        clamp(baseline + depth * offset, H * 0.2, H * 0.86),
      ]);
    }
  }
  nodes.push([end, z]);
  return nodes;
}
