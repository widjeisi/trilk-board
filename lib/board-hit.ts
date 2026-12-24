import type { BoardItem, Point } from "./board";
import { resolveGeometry, geometryHit } from "./geometry.ts";
import { insidePaths } from "./fill.ts";
import { bounds } from "./selection.ts";

function dist(x: number, y: number, a: number, b: number, c: number, d: number) {
  const t = Math.max(
    0,
    Math.min(1, ((x - a) * (c - a) + (y - b) * (d - b)) / ((c - a) ** 2 + (d - b) ** 2 || 1)),
  );
  return Math.hypot(x - a - t * (c - a), y - b - t * (d - b));
}
export function hit(items: BoardItem[], p: Point, z: number) {
  const all = new Map(items.map((i) => [i.id, i])),
    ordered = [...items].reverse();
  const priority = ordered.filter((i) => {
    if (i.kind !== "geometry") return false;
    const g = resolveGeometry(i, all);
    return g?.handles.some((h, n) => g.editable[n] && Math.hypot(h[0] - p[0], h[1] - p[1]) < 10 / z);
  });
  const handles = new Set(priority);
  return [...priority, ...ordered.filter((i) => !handles.has(i))].find((i) => {
    if (i.fading) return false;
    if (i.kind === "fill") return insidePaths(i.paths || [], p[0] - i.x, p[1] - i.y);
    if (i.kind === "geometry") return geometryHit(i, [p[0], p[1]], all, 8 / z);
    if (i.kind === "stroke")
      return i.points?.some((v, n) => {
        const a = i.points![Math.max(0, n - 1)];
        return dist(p[0] - i.x, p[1] - i.y, a[0], a[1], v[0], v[1]) < Math.max(7 / z, i.size / 2);
      });
    if (i.kind === "arrow") return dist(p[0], p[1], i.x, i.y, i.x + (i.w || 0), i.y + (i.h || 0)) < 10 / z;
    const b = bounds(i, all);
    return (
      p[0] >= b.x - 5 / z && p[0] <= b.x + b.w + 5 / z && p[1] >= b.y - 5 / z && p[1] <= b.y + b.h + 5 / z
    );
  });
}
