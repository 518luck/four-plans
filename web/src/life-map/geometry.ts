import type { MapPoint } from "../../../shared/contracts";

// Store the chosen point independently of the screen and zoom level.
export function mapPoint(x: number, y: number): MapPoint {
  return {
    x: Math.min(1, Math.max(0, x)),
    y: Math.min(1, Math.max(0, y)),
  };
}

// Allow room for the pole without changing the saved position at the edges.
export function markerPoint({ x, y }: MapPoint, width: number): MapPoint {
  const height = (width * 9) / 16;
  const pole = Math.min(58, Math.max(32, width * 0.064));
  return {
    x: Math.min(1 - 15 / width, Math.max(15 / width, x)),
    y: Math.min(1 - 10 / height, Math.max(pole / height, y)),
  };
}

export function pointStyle({ x, y }: MapPoint) {
  return { left: `${x * 100}%`, top: `${y * 100}%` };
}

// A bend between stops keeps the path in the painting, even along an edge.
export function routePath(points: MapPoint[]) {
  return points
    .map(({ x, y }, index) => {
      const end = `${x * 1600} ${y * 900}`;
      if (!index) return `M ${end}`;
      const start = points[index - 1];
      const dx = (x - start.x) * 1600;
      const dy = (y - start.y) * 900;
      const bend =
        (index % 2 ? 1 : -1) * Math.min(0.3, 145 / Math.hypot(dx, dy));
      const cx = (x + start.x) * 800 - dy * bend;
      const cy = (y + start.y) * 450 + dx * bend;
      return `Q ${Math.min(1580, Math.max(20, cx))} ${Math.min(880, Math.max(20, cy))} ${end}`;
    })
    .join(" ");
}
