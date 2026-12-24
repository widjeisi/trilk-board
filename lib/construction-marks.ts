import { seriesColor } from "./appearance.ts";
import type { XY } from "./geometry";
import { EPS, add, sub, mul, dot, cross, norm, unit, perp, mid } from "./geometry-vectors.ts";

// These are resolved coordinates for display only. They are never board objects.
export type MarkSpec =
  | { kind: "halves"; a: XY; b: XY; perpendicular?: boolean; guide?: boolean; center?: boolean }
  | { kind: "bisector"; origin: XY; a: XY; b: XY; extent: number; guide?: boolean }
  | { kind: "normal" | "parallel"; anchor: XY; a: XY; b: XY; infinite: boolean }
  | { kind: "midline"; a: XY; b: XY; c: XY }
  | { kind: "tangent"; center: XY; contact: XY }
  | { kind: "circle"; center: XY; triangle?: XY[] };

export type Mark = {
  kind: "tick" | "arc" | "right" | "parallel" | "guide" | "point" | "tag";
  points: XY[];
  text?: string;
  colorIndex?: number;
};

// Compare measurements in world coordinates, before rounding a displayed label.
// Ignore only floating point noise from projections and rotations.
function measurementIndex(next?: () => number) {
  const values = new Map<number, number>();
  return (value: number) => {
    const key = Math.round(value / EPS);
    if (!values.has(key)) values.set(key, next ? next() : values.size);
    return values.get(key)!;
  };
}

export function markGroups(manualTicks = false) {
  // Each type keeps its own line styles. Share the palette so that an angle
  // and a segment never get the same color, even on mixed constructions.
  let nextColor = 0;
  const allocate = () => nextColor++;
  return {
    length: measurementIndex(), angle: measurementIndex(), direction: measurementIndex(), manualTicks,
    lengthColor: measurementIndex(allocate), angleColor: measurementIndex(allocate),
  };
}

// More than three families still need unambiguous signs, even in monochrome.
function letter(n: number): string {
  return (n >= 26 ? letter(Math.floor(n / 26) - 1) : "") + String.fromCharCode(97 + n % 26);
}

// A smooth wave or a pair of angular teeth. Both start and end on the axis.
function profile(style: number, t: number) {
  if (style === 0) return 0;
  if (style === 1) return Math.sin(2 * Math.PI * t);
  return 1 - 4 * Math.abs(((2 * t + 0.25) % 1) - 0.5);
}

export function constructionMarks(spec?: MarkSpec, groups = markGroups()): Mark[] {
  if (!spec) return [];
  const marks: Mark[] = [];
  let colorIndex: number | undefined;
  function path(kind: Mark["kind"], ...points: XY[]) {
    marks.push({ kind, points, colorIndex });
  }
  function tag(index: number, at: XY) {
    if (index >= 3) marks.push({ kind: "tag", points: [at], text: letter(index - 3), colorIndex });
  }
  function halves(a: XY, b: XY) {
    const d = sub(b, a), u = unit(d), n = perp(u);
    // Reserve the single straight tick when the user has placed one manually.
    const length = norm(d) / 2;
    const index = groups.length(length) + Number(groups.manualTicks);
    colorIndex = groups.lengthColor(length);
    const style = index < 3 ? index : 1;
    const size = Math.min(style ? 8 : 6, norm(d) / 9);
    for (const fraction of [0.25, 0.75]) {
      const p = add(a, mul(d, fraction));
      if (!style) path("tick", add(p, mul(n, -size)), add(p, mul(n, size)));
      else {
        const steps = style === 1 ? 24 : 8;
        path("tick", ...Array.from({ length: steps + 1 }, (_, i) => {
          const t = i / steps;
          return add(add(p, mul(n, size * (2 * t - 1))), mul(u, size * 0.38 * profile(style, t)));
        }));
      }
      tag(index, add(p, mul(n, (size + 8) * (n[1] < 0 || (n[1] === 0 && n[0] < 0) ? -1 : 1))));
    }
    // A midpoint, perpendicular square or parallel arrow may follow this pair.
    colorIndex = undefined;
  }
  function square(o: XY, u: XY, v: XY, size: number) {
    if (size <= EPS) return;
    const a = add(o, mul(u, size)), b = add(o, mul(v, size));
    path("right", a, add(a, mul(v, size)), b);
  }
  function parallel(p: XY, q: XY, u: XY, size: number) {
    // The direction of a line is unchanged when its two endpoints are swapped.
    if (u[0] < -EPS || (Math.abs(u[0]) <= EPS && u[1] < 0)) u = mul(u, -1);
    const index = groups.direction(Math.atan2(u[1], u[0]));
    const count = index < 3 ? index + 1 : 1, n = perp(u);
    for (const center of [p, q]) {
      for (let i = 0; i < count; i++) {
        const base = add(center, mul(u, size * (i - (count - 1) / 2 - 0.55)));
        path("parallel", add(base, mul(n, size)), add(base, mul(u, size * 1.25)), add(base, mul(n, -size)));
      }
      tag(index, add(center, mul(n, size + 8)));
    }
  }
  switch (spec.kind) {
    case "halves": {
      const { a, b } = spec;
      if (spec.guide) path("guide", a, b);
      halves(a, b);
      if (spec.center) path("point", mid(a, b));
      if (spec.perpendicular) {
        const u = unit(sub(b, a));
        square(mid(a, b), u, perp(u), Math.min(13, norm(sub(a, b)) * 0.14));
      }
      break;
    }
    case "bisector": {
      const { origin, a, b, extent } = spec;
      const u = sub(a, origin), v = sub(b, origin);
      // The same angle can also be constructed by selecting the rays in reverse.
      const sweep = Math.atan2(cross(u, v), dot(u, v));
      const first = sweep < 0 ? v : u;
      const start = Math.atan2(first[1], first[0]), half = Math.abs(sweep) / 2;
      const r = Math.min(33, 0.32 * norm(u), 0.32 * norm(v), 0.46 * extent);
      if (r <= EPS) break;
      if (spec.guide) path("guide", a, origin, b);
      const radial = (t: number, radius: number) =>
        add(origin, mul([Math.cos(start + half * t), Math.sin(start + half * t)], radius));
      const index = groups.angle(half), style = index < 3 ? index : 0;
      colorIndex = groups.angleColor(half);
      const amplitude = Math.min(2.6, r * 0.12, r * half * 0.18);
      for (const k of [0, 1]) {
        // Stagger the radii, never the angle or the endpoints' directions.
        const radius = r * (1 + k * 0.16);
        path("arc", ...Array.from({ length: 33 }, (_, i) => {
          const t = i / 32;
          return radial(k + t, radius + amplitude * profile(style, t));
        }));
        if (style === 0) {
          const tick = Math.min(4, r * 0.18);
          path("tick", radial(k + 0.5, radius - tick), radial(k + 0.5, radius + tick));
        }
        tag(index, radial(k + 0.5, radius + 12));
      }
      break;
    }
    case "normal":
    case "parallel": {
      const { a, b, anchor, infinite } = spec;
      const u = unit(sub(b, a)), length = norm(sub(b, a));
      const distance = dot(sub(anchor, a), u);
      const foot = add(a, mul(u, distance));
      const offset = sub(anchor, foot);
      if (spec.kind === "parallel") {
        const p = infinite ? foot : mid(a, b);
        parallel(p, add(p, offset), u, Math.min(6, length / 7));
        break;
      }
      if (!infinite && (distance < -EPS || distance > length + EPS))
        path("guide", distance < 0 ? a : b, foot);
      const along = !infinite && distance > length / 2 ? mul(u, -1) : u;
      const height = norm(offset);
      square(foot, along, height > EPS ? unit(offset) : perp(u),
        Math.min(13, length * 0.2, height > EPS ? height * 0.35 : 13));
      break;
    }
    case "midline": {
      const { a, b, c } = spec;
      halves(a, b);
      halves(a, c);
      parallel(mid(b, c), mid(mid(a, b), mid(a, c)), unit(sub(c, b)), Math.min(6, norm(sub(c, b)) / 10));
      break;
    }
    case "tangent": {
      const { center, contact } = spec;
      const v = sub(center, contact), u = unit(v);
      path("guide", center, contact);
      path("point", center);
      square(contact, u, perp(u), Math.min(13, norm(v) * 0.35));
      break;
    }
    case "circle": {
      const { center, triangle } = spec;
      path("point", center);
      if (triangle) triangle.forEach((p, i) => {
        const u = unit(sub(triangle[(i + 1) % 3], p));
        path("point", add(p, mul(u, dot(sub(center, p), u))));
      });
      break;
    }
  }
  return marks;
}

export function drawConstructionMarks(ctx: CanvasRenderingContext2D, marks: Mark[]) {
  ctx.save();
  ctx.lineWidth = Math.max(1.5, Math.min(2.5, ctx.lineWidth));
  const stroke = ctx.strokeStyle, fill = ctx.fillStyle;
  for (const { kind, points, text, colorIndex } of marks) {
    const color = colorIndex === undefined ? undefined : seriesColor(colorIndex);
    ctx.strokeStyle = color ?? stroke;
    ctx.fillStyle = color ?? fill;
    ctx.beginPath();
    if (kind === "tag") {
      ctx.font = "600 12px Inter, sans-serif";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(text!, ...points[0]);
    } else if (kind === "point") {
      ctx.arc(...points[0], 3, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.setLineDash(kind === "guide" ? [5, 5] : []);
      points.forEach((p, i) => i ? ctx.lineTo(...p) : ctx.moveTo(...p));
      ctx.stroke();
    }
  }
  ctx.restore();
}
