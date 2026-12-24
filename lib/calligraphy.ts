import type { BoardItem, Point } from "./board";
import { cachedStroke, traceStroke } from "./stroke-path.ts";
// A fixed, slanted broad nib. The inverse path transform keeps the smoothed
// centreline unchanged while the canvas transform turns its circular nib oval.
const ANGLE = -Math.PI / 4,
  RATIO = 0.22,
  C = Math.cos(ANGLE),
  S = Math.sin(ANGLE);
export const CALLIGRAPHY_NIB = { angle: ANGLE, ratio: RATIO, a: C, b: S, c: -S * RATIO, d: C * RATIO };
const paths = new WeakMap<Path2D, Path2D>();
export function usesCalligraphy(item: Pick<BoardItem, "calligraphy" | "brush">) {
  return item.calligraphy === true && (!item.brush || item.brush === "pen");
}
export const inverseNibPoint = (x: number, y: number): [number, number] => [
  C * x + S * y,
  (-S * x + C * y) / RATIO,
];
export function traceCalligraphy(
  target: Pick<CanvasRenderingContext2D, "moveTo" | "bezierCurveTo">,
  points: Point[],
  smoothing?: number,
) {
  traceStroke(
    {
      moveTo(x, y) {
        target.moveTo(...inverseNibPoint(x, y));
      },
      bezierCurveTo(a, b, c, d, e, f) {
        target.bezierCurveTo(...inverseNibPoint(a, b), ...inverseNibPoint(c, d), ...inverseNibPoint(e, f));
      },
    },
    points,
    smoothing,
  );
}
function cachedCalligraphy(points: Point[], smoothing?: number) {
  const source = cachedStroke(points, smoothing);
  if (!source) return null;
  let path = paths.get(source);
  if (!path) {
    path = new Path2D();
    path.addPath(source, { a: C, b: -S / RATIO, c: S, d: C / RATIO, e: 0, f: 0 });
    paths.set(source, path);
  }
  return path;
}
/** Called after the normal stroke colour, opacity and position have been set. */
export function drawCalligraphy(ctx: CanvasRenderingContext2D, item: BoardItem) {
  const points = item.points!;
  ctx.transform(C, S, -S * RATIO, C * RATIO, 0, 0);
  if (points.length === 1) {
    const p = inverseNibPoint(points[0][0], points[0][1]);
    ctx.beginPath();
    ctx.arc(p[0], p[1], item.size / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  const path = cachedCalligraphy(points, item.smoothing);
  if (path) ctx.stroke(path);
  else {
    ctx.beginPath();
    traceCalligraphy(ctx, points, item.smoothing);
    ctx.stroke();
  }
}
