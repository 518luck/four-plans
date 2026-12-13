import type { Stamp } from "./scenery.ts";
import { placeStamp } from "./sceneryArt.ts";

export type SceneryEdit =
  | { type: "place"; stamp: Stamp }
  | { type: "erase"; index: number }
  | { type: "undo" };

export function updateScenery(
  stamps: Stamp[],
  history: Stamp[][],
  latest: string,
  edit: SceneryEdit,
) {
  // Indices and undo snapshots only refer to the layout the user saw.
  const changed = latest !== JSON.stringify(stamps);
  const current: Stamp[] = changed ? JSON.parse(latest) : stamps;
  if (changed && edit.type !== "place")
    return { stamps: current, history: [], conflict: true };
  if (edit.type === "undo")
    return { stamps: history.at(-1) ?? current, history: history.slice(0, -1) };
  return {
    stamps:
      edit.type === "place"
        ? placeStamp(current, edit.stamp)
        : current.filter((_, i) => i !== edit.index),
    history: changed ? [current] : [...history.slice(-19), current],
  };
}
