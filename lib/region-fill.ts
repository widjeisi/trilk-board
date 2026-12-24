import { drawStroke, type BoardItem } from "./board.ts";
import { floodRegion, insidePaths, MAX_FILL_PIXELS, tracePixels } from "./fill.ts";
import { clipLine, resolveGeometry, type ItemMap, type Rect, type XY } from "./geometry.ts";
import { add, cross, dot, EPS, mul, norm, sub, unit } from "./geometry-vectors.ts";
import { bounds } from "./selection.ts";

type Boundary = {
  item: BoardItem;
  box: Rect;
  polygon?: XY[];
  oval?: [center: XY, rx: number, ry: number, rotation: number];
  edge?: [XY, XY];
  infinite?: boolean;
};

function boundary(item: BoardItem, all: ItemMap): Boundary | null {
  if (item.kind === "geometry") {
    const g = resolveGeometry(item, all);
    // Construction labels, hatches, points and angle marks are not walls.
    if (!g || g.paths || g.kind === "point") return null;
    const [a, b] = g.vertices;
    if (g.kind === "line" || g.kind === "segment")
      return { item, box: extent([a, b]), edge: [a, b], infinite: g.kind === "line" };
    if (g.kind === "polygon") return { item, box: extent(g.vertices), polygon: g.vertices };
    if (g.kind === "circle" || g.kind === "ellipse") {
      const [rx, ry] = g.radii ?? [g.radius!, g.radius!];
      return { item, box: bounds(item, all), oval: [a, rx, ry, g.rotation ?? 0] };
    }
  }
  if (item.kind === "stroke") return { item, box: bounds(item) };
  if (item.kind === "arrow")
    return { item, box: bounds(item), edge: [[item.x, item.y], [item.x + item.w!, item.y + item.h!]] };
  if (item.kind === "rect" || item.kind === "ellipse") {
    const box = bounds(item), { x, y, w, h } = box;
    return item.kind === "rect"
      ? { item, box, polygon: [[x, y], [x + w, y], [x + w, y + h], [x, y + h]] }
      : { item, box, oval: [[x + w / 2, y + h / 2], w / 2, h / 2, 0] };
  }
  return null;
}

function extent(points: XY[]): Rect {
  const xx = points.map(p => p[0]), yy = points.map(p => p[1]);
  const x = Math.min(...xx), y = Math.min(...yy);
  return { x, y, w: Math.max(...xx) - x, h: Math.max(...yy) - y };
}

function overlaps(a: Rect, b: Rect, pad = 0) {
  return a.x <= b.x + b.w + pad && a.x + a.w + pad >= b.x &&
    a.y <= b.y + b.h + pad && a.y + a.h + pad >= b.y;
}

function encloses(shape: Boundary, p: XY) {
  if (shape.polygon) return insidePaths([shape.polygon], ...p);
  if (!shape.oval) return false;
  const [center, rx, ry, angle] = shape.oval, [x, y] = sub(p, center);
  const c = Math.cos(angle), s = Math.sin(angle);
  return Math.hypot((x * c + y * s) / rx, (y * c - x * s) / ry) < 1;
}

// Clip to the clicked side of each complete chord. A finite line ending inside
// the polygon must never be extended into a cut: use connectivity in that case.
function splitPolygon(vertices: XY[], cuts: Boundary[], p: XY) {
  let cell = vertices;
  const rest: XY[][] = [];
  for (const cut of cuts) {
    if (!cut.edge) return;
    const [a, b] = cut.edge, direction = unit(sub(b, a));
    const side = (v: XY) => cross(direction, sub(v, a));
    const distance = cell.map(side);
    if (Math.min(...distance) >= -EPS || Math.max(...distance) <= EPS) continue;
    const left: XY[] = [], right: XY[] = [], chord: number[] = [];
    for (let i = 0; i < cell.length; i++) {
      const j = (i + 1) % cell.length, v = cell[i], d = distance[i], next = distance[j];
      if (d >= -EPS) left.push(v);
      if (d <= EPS) right.push(v);
      if (Math.abs(d) <= EPS) chord.push(dot(sub(v, a), direction));
      if ((d > EPS && next < -EPS) || (d < -EPS && next > EPS)) {
        const at = add(v, mul(sub(cell[j], v), d / (d - next)));
        left.push(at);
        right.push(at);
        chord.push(dot(sub(at, a), direction));
      }
    }
    if (chord.length !== 2) return;
    if (!cut.infinite) {
      const lo = Math.min(...chord), hi = Math.max(...chord), length = norm(sub(b, a));
      if (hi <= EPS || lo >= length - EPS) continue;
      if (lo < -EPS || hi > length + EPS) return;
    }
    if (Math.abs(side(p)) <= cut.item.size / 2) return null;
    const positive = side(p) > 0;
    cell = positive ? left : right;
    rest.push(positive ? right : left);
    if (rest.length > 256) return;
  }
  return { paths: [cell], rest };
}

function convex(poly: XY[]) {
  return poly.every((a, i) => {
    const edge = sub(poly[(i + 1) % poly.length], a);
    const sides = poly.map(v => cross(edge, sub(v, a)));
    return Math.max(...sides) <= EPS || Math.min(...sides) >= -EPS;
  });
}

// Scan the enclosing figure in world coordinates, even if its tip is offscreen.
// Only freehand loops without a containing figure need the viewport as a limit.
function raster(box: Rect, resolution: number) {
  // Reserve four pixels per side plus rounding, within the flood budget.
  const limit = 4096, margin = 9;
  const scale = Math.min(resolution, limit / Math.max(box.w, box.h),
    Math.sqrt((MAX_FILL_PIXELS - margin * (2 * limit + margin)) / (box.w * box.h)));
  const canvas = document.createElement("canvas");
  canvas.width = Math.ceil(box.w * scale) + 8;
  canvas.height = Math.ceil(box.h * scale) + 8;
  const { width, height } = canvas;
  if (width * height > MAX_FILL_PIXELS) return null;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return null;
  ctx.setTransform(scale, 0, 0, scale, 4 - box.x * scale, 4 - box.y * scale);
  function pixels(threshold: number) {
    const data = ctx!.getImageData(0, 0, width, height).data;
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < mask.length; i++) mask[i] = Number(data[i * 4 + 3] > threshold);
    return mask;
  }
  function world(paths: XY[][] | null) {
    return paths?.map(path => path.map(([x, y]): XY =>
      [box.x + (x - 4) / scale, box.y + (y - 4) / scale])) ?? null;
  }
  return { ctx, scale, width, height, pixels, world };
}

function outline(ctx: CanvasRenderingContext2D, shape: Boundary, box: Rect) {
  ctx.beginPath();
  if (shape.oval) {
    const [center, rx, ry, angle] = shape.oval;
    ctx.ellipse(...center, rx, ry, angle, 0, 2 * Math.PI);
  } else if (shape.edge) {
    const line = shape.infinite ? clipLine(...shape.edge, box) : shape.edge;
    if (!line) return;
    ctx.moveTo(...line[0]);
    ctx.lineTo(...line[1]);
  } else if (shape.polygon) {
    trace(ctx, [shape.polygon]);
  }
}

function trace(ctx: CanvasRenderingContext2D, paths: XY[][]) {
  for (const path of paths) {
    ctx.moveTo(...path[0]);
    for (let i = 1; i < path.length; i++) ctx.lineTo(...path[i]);
    ctx.closePath();
  }
}

function scan(shapes: Boundary[], box: Rect, p: XY, resolution: number) {
  const grid = raster(box, resolution);
  if (!grid) return null;
  const { ctx, width, height, scale } = grid;
  ctx.lineJoin = ctx.lineCap = "round";
  for (const shape of shapes) {
    if (shape.item.kind === "stroke") drawStroke(ctx, shape.item);
    else {
      outline(ctx, shape, box);
      ctx.lineWidth = Math.max(1 / scale, shape.item.size);
      ctx.stroke();
    }
  }
  const paths = floodRegion(grid.pixels(8), width, height,
    (p[0] - box.x) * scale + 4, (p[1] - box.y) * scale + 4, true);
  return grid.world(paths);
}

function paint(paths: XY[][], color: string, fillOpacity: number, previous?: BoardItem): BoardItem {
  const box = extent(paths.flat());
  return {
    id: previous?.id ?? crypto.randomUUID(), created: previous?.created,
    kind: "fill", ...box, color, size: 1, fillOpacity,
    paths: paths.map(path => path.map(([x, y]) => [
      Math.round((x - box.x) * 1000) / 1000,
      Math.round((y - box.y) * 1000) / 1000,
    ])),
  };
}

// Preserve previously painted areas outside the new cell. Comparing coverage
// rather than colors also handles translucent paint and holes.
function remainder(previous: BoardItem, shape: Boundary | undefined, paths: XY[][]) {
  const box = shape?.box ?? bounds(previous);
  const grid = raster(box, 2);
  if (!grid) return null;
  const { ctx, width, height } = grid;
  if (shape) outline(ctx, shape, box);
  else {
    ctx.save();
    ctx.translate(previous.x, previous.y);
    trace(ctx, previous.paths!);
    ctx.restore();
  }
  ctx.fill("evenodd");
  ctx.save();
  ctx.resetTransform();
  const old = grid.pixels(127);
  ctx.clearRect(0, 0, width, height);
  ctx.restore();
  ctx.beginPath();
  trace(ctx, paths);
  ctx.fill("evenodd");
  const next = grid.pixels(127);
  let kept = 0, removed = 0;
  for (let i = 0; i < old.length; i++) {
    if (!old[i]) continue;
    if (next[i]) { old[i] = 0; removed++; }
    else kept++;
  }
  if (!removed) return undefined;
  if (!kept) return [];
  return grid.world(tracePixels(old, width, height));
}

type FillPlan = { upserts: BoardItem[]; removeIds: string[] };

export function planFill(all: ItemMap, p: XY, viewport: Rect, zoom: number, color: string,
  fillOpacity: number): FillPlan | null {
  const shapes: Boundary[] = [], paintLayers: BoardItem[] = [];
  let target: Boundary | undefined;
  for (const item of all.values()) {
    if (item.fading) continue;
    if (item.kind === "fill") { paintLayers.push(item); continue; }
    const shape = boundary(item, all);
    if (!shape) continue;
    shapes.push(shape);
    if (encloses(shape, p) && (!target || shape.box.w * shape.box.h <= target.box.w * target.box.h))
      target = shape;
  }
  const box = target?.box ?? viewport;
  const cuts = shapes.filter(s => s !== target && (s.infinite
    ? !!clipLine(...s.edge!, box) : overlaps(box, s.box, s.item.size / 2)));
  const split = target?.polygon && convex(target.polygon)
    ? splitPolygon(target.polygon, cuts, p) : undefined;
  if (split === null) return null;
  const upserts: BoardItem[] = [], removeIds: string[] = [];
  const whole = !cuts.length || split?.rest.length === 0 ? target?.item : undefined;
  const previous = paintLayers.filter(item => overlaps(box, bounds(item)));
  if (whole && !previous.length)
    return { upserts: [{ ...whole, fill: color, fillOpacity }], removeIds };

  const paths = split?.paths ?? scan(target ? [target, ...cuts] : cuts, box, p, target ? 2 : zoom);
  if (!paths) {
    // A standalone fill can still be recolored if its original ink was erased.
    const orphan = !target && previous.reverse().find(i => insidePaths(i.paths!, p[0] - i.x, p[1] - i.y));
    return orphan ? { upserts: [{ ...orphan, color, fillOpacity }], removeIds } : null;
  }

  if (whole) upserts.push({ ...whole, fill: color, fillOpacity });
  // An enclosing shape may already be opaque, even when the smallest shape
  // under the pointer is unpainted. Cut the cell out of each such background.
  for (const shape of shapes) {
    const { item } = shape;
    if (!item.fill || item === whole || !encloses(shape, p)) continue;
    const rest = shape === target && split ? split.rest : remainder(item, shape, paths);
    if (!rest) return null;
    upserts.push({ ...item, fill: undefined });
    if (rest.length) upserts.push(paint(rest, item.fill, item.fillOpacity ?? 0.25));
  }

  // Reuse a covered fill instead of stacking translucent duplicates. If a
  // divider was removed the new cell can replace several old fills at once.
  const region = extent(paths.flat());
  let reusable: BoardItem | undefined;
  for (const old of previous) {
    const b = bounds(old);
    if (!overlaps(region, b, -EPS)) continue;
    if (split && old.paths?.length === 1) {
      const points: XY[] = old.paths[0].map(([x, y]) => [x + old.x, y + old.y]);
      const cell = paths[0];
      if (points.length === cell.length && points.every((v, i) => norm(sub(v, cell[i])) < 0.001)) {
        if (!whole && !reusable) reusable = old;
        else removeIds.push(old.id);
        continue;
      }
      // Adjacent cells often share a diagonal. Do not resample the other side.
      if (cell.some((v, i) => {
        const axis = unit(sub(cell[(i + 1) % cell.length], v));
        const side = Math.sign(cross(axis, sub(p, v)));
        return points.every(q => side * cross(axis, sub(q, v)) <= 0.001);
      })) continue;
    }
    const rest = remainder(old, undefined, paths);
    if (rest === null) return null;
    if (!rest) continue;
    if (rest.length) upserts.push(paint(rest, old.color, old.fillOpacity ?? 0.25, old));
    else if (!whole && !reusable) reusable = old;
    else removeIds.push(old.id);
  }
  if (!whole) upserts.push(paint(paths, color, fillOpacity, reusable));
  return { upserts, removeIds };
}
