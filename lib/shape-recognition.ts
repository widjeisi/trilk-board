import type { BoardItem } from "./board";
import {
  REGULAR_POLYGONS,
  radialVertices,
  cleanGeometry,
  resolveGeometry,
  validGeometry,
  add,
  sub,
  mul,
  norm,
  dot,
  cross,
  type XY,
  type GeoSpec,
  type GeoType,
} from "./geometry.ts";
const distance = (a: XY, b: XY) => norm(sub(a, b));
const unit = (v: XY): XY => mul(v, 1 / (norm(v) || 1));
const perpendicular = (v: XY): XY => [-v[1], v[0]];
function pathLength(p: XY[]) {
  return p.slice(1).reduce((n, q, i) => n + distance(q, p[i]), 0);
}
function resample(p: XY[], count = 192): XY[] {
  const total = pathLength(p);
  if (!total || count < 2) return [];
  const step = total / (count - 1),
    out: XY[] = [p[0]];
  let walked = 0,
    target = step;
  for (let i = 1; i < p.length; i++) {
    const d = distance(p[i - 1], p[i]);
    while (target <= walked + d && out.length < count) {
      out.push(add(p[i - 1], mul(sub(p[i], p[i - 1]), (target - walked) / (d || 1))));
      target += step;
    }
    walked += d;
  }
  if (out.length < count) out.push(p.at(-1)!);
  else out[out.length - 1] = p.at(-1)!;
  return out;
}
function lineError(p: XY[], a: XY, b: XY) {
  const u = unit(sub(b, a));
  return Math.sqrt(p.reduce((n, q) => n + cross(sub(q, a), u) ** 2, 0) / p.length);
}
function simplify(p: XY[], epsilon: number): XY[] {
  if (p.length < 3) return p;
  const a = p[0],
    b = p.at(-1)!,
    u = sub(b, a);
  let best = 0,
    index = 0;
  for (let i = 1; i < p.length - 1; i++) {
    const t = Math.max(0, Math.min(1, dot(sub(p[i], a), u) / (dot(u, u) || 1))),
      d = distance(p[i], add(a, mul(u, t)));
    if (d > best) {
      best = d;
      index = i;
    }
  }
  return best > epsilon
    ? [...simplify(p.slice(0, index + 1), epsilon).slice(0, -1), ...simplify(p.slice(index), epsilon)]
    : [a, b];
}
function corners(points: XY[], epsilon: number): XY[] {
  const p = points.slice(0, -1);
  let far = 0;
  for (let i = 1; i < p.length; i++) if (distance(p[i], p[0]) > distance(p[far], p[0])) far = i;
  const v = [
    ...simplify(p.slice(0, far + 1), epsilon).slice(0, -1),
    ...simplify([...p.slice(far), p[0]], epsilon).slice(0, -1),
  ];
  let changed = true;
  while (changed && v.length > 3) {
    changed = false;
    for (let i = 0; i < v.length; i++) {
      const a = v[(i + v.length - 1) % v.length],
        b = v[i],
        c = v[(i + 1) % v.length];
      if (lineError([b], a, c) < epsilon && dot(sub(b, a), sub(c, b)) > 0) {
        v.splice(i, 1);
        changed = true;
        break;
      }
    }
  }
  return v;
}
function simplePolygon(p: XY[]) {
  for (let i = 0; i < p.length; i++)
    for (let j = i + 2; j < p.length; j++) {
      if (i === 0 && j === p.length - 1) continue;
      const a = p[i],
        b = p[(i + 1) % p.length],
        c = p[j],
        d = p[(j + 1) % p.length];
      if (
        cross(sub(b, a), sub(c, a)) * cross(sub(b, a), sub(d, a)) < 0 &&
        cross(sub(d, c), sub(a, c)) * cross(sub(d, c), sub(b, c)) < 0
      )
        return false;
    }
  return true;
}
// Least-squares similarity fit. Rotating or reversing the input must not
// change the number of sides or flip an irregular polygon into a regular one.
function radialSpec(vertices: XY[]): GeoSpec | null {
  const n = vertices.length;
  if (n < 5 || n > 12) return null;
  const center = mul(
    vertices.reduce((sum, v) => add(sum, v), [0, 0] as XY),
    1 / n,
  );
  const sign = Math.sign(
    vertices.reduce((sum, p, i) => sum + cross(sub(p, center), sub(vertices[(i + 1) % n], center)), 0),
  );
  const outer = Math.max(...vertices.map((q) => distance(q, center)));
  const star = n === 10 && vertices.some((p) => distance(p, center) < 0.65 * outer);
  const start = star && distance(center, vertices[1]) > distance(center, vertices[0]) ? 1 : 0;
  const ordered = vertices.map((_, i) => vertices[(start + sign * i + n) % n]);
  let axis: XY = [0, 0],
    weight = 0;
  ordered.forEach((p, i) => {
    const t = (-2 * Math.PI * i) / n,
      r = star && i % 2 ? 0.45 : 1,
      d = sub(p, center);
    axis = add(axis, mul(add(mul(d, Math.cos(t)), mul(perpendicular(d), Math.sin(t))), r));
    weight += r * r;
  });
  axis = mul(axis, 1 / weight);
  const rim = add(center, axis),
    radius = norm(axis);
  if (!sign || !radius) return null;
  const errors = radialVertices(center, rim, n, star).map((p, i) => distance(p, ordered[i]) / radius);
  if (Math.max(...errors) > 0.12 || errors.reduce((sum, d) => sum + d * d, 0) > n * 0.06 ** 2) return null;
  return { type: star ? "star" : REGULAR_POLYGONS[n - 5], handles: [center, rim] };
}
function polygonSpec(vertices: XY[]): GeoSpec {
  const radial = radialSpec(vertices);
  if (radial) return radial;
  let v = [...vertices],
    type: GeoType = "polygon",
    handles = v,
    flip = 1;
  const equal = (a: number, b: number) => Math.abs(a - b) / Math.max(a, b) < 0.06;
  const parallel = (a: XY, b: XY) => Math.abs(cross(unit(a), unit(b))) < 0.12;
  const right = (a: XY, b: XY) => Math.abs(dot(unit(a), unit(b))) < 0.12;
  if (v.length === 3) {
    const lens = v.map((p, i) => distance(p, v[(i + 1) % 3]));
    if (equal(lens[0], lens[1]) && equal(lens[1], lens[2])) {
      type = "triangle-equilateral";
      handles = [v[0], v[1]];
      flip = Math.sign(cross(sub(v[1], v[0]), sub(v[2], v[0]))) || 1;
    } else {
      const r = v.findIndex((p, i) => right(sub(v[(i + 1) % 3], p), sub(v[(i + 2) % 3], p)));
      if (r >= 0) {
        type = "triangle-right";
        handles = [v[r], v[(r + 1) % 3], v[(r + 2) % 3]];
      } else {
        const top = v.findIndex((p, i) => equal(distance(p, v[(i + 1) % 3]), distance(p, v[(i + 2) % 3])));
        if (top >= 0) {
          type = "triangle-isosceles";
          handles = [v[(top + 1) % 3], v[(top + 2) % 3], v[top]];
        } else {
          type = "triangle";
          handles = v;
        }
      }
    }
  }
  if (v.length === 4) {
    let s = v.map((p, i) => sub(v[(i + 1) % 4], p));
    const p0 = parallel(s[0], s[2]),
      p1 = parallel(s[1], s[3]);
    if (p0 && p1) {
      if (right(s[0], s[1])) {
        if (equal(norm(s[0]), norm(s[1]))) {
          type = "square";
          handles = [v[0], v[2]];
        } else {
          type = "rectangle";
          handles = [v[0], v[1], v[3]];
        }
      } else if (equal(norm(s[0]), norm(s[1]))) {
        type = "rhombus";
        handles = [v[0], v[2], v[1]];
      } else {
        type = "parallelogram";
        handles = [v[0], v[1], v[3]];
      }
    } else if (p0 || p1) {
      if (p1) v = [v[1], v[2], v[3], v[0]];
      s = v.map((p, i) => sub(v[(i + 1) % 4], p));
      const u = unit(s[0]);
      if (dot(sub(v[2], v[0]), u) < dot(sub(v[3], v[0]), u)) v = [v[1], v[0], v[3], v[2]];
      // The constrained trapezoids use A,D as the perpendicular leg and a lower base AB.
      if (right(sub(v[1], v[0]), sub(v[3], v[0]))) {
        type = "trapezoid-right";
        handles = [v[0], v[1], v[2]];
      } else if (right(sub(v[0], v[1]), sub(v[2], v[1]))) {
        v = [v[1], v[0], v[3], v[2]];
        type = "trapezoid-right";
        handles = [v[0], v[1], v[2]];
      } else if (equal(distance(v[0], v[3]), distance(v[1], v[2]))) {
        if (distance(v[0], v[1]) < distance(v[2], v[3])) v = [v[2], v[3], v[0], v[1]];
        type = "trapezoid-isosceles";
        handles = [v[0], v[1], v[2]];
      } else {
        type = "trapezoid";
        handles = v;
      }
    }
  }
  return cleanGeometry({ type, handles, flip });
}
/** Join completed gestures by nearby endpoints, never by their interiors. */
export function joinedShapePath(strokes: BoardItem[], tolerance: number): XY[] | null {
  if (
    !strokes.length ||
    strokes.length > 12 ||
    strokes.some(
      (s) =>
        s.kind !== "stroke" ||
        (s.brush && s.brush !== "pen") ||
        s.color !== strokes[0].color ||
        s.size !== strokes[0].size ||
        !!s.calligraphy !== !!strokes[0].calligraphy,
    )
  )
    return null;
  // Equal-distance sampling of an already simplified four-corner stroke cuts off its corners.
  const paths = strokes
    .map((s) => {
      const path = (s.points || []).map((p): XY => [p[0] + s.x, p[1] + s.y]);
      return path.length > 192 ? resample(path, 192) : path;
    })
    .filter((p) => p.length > 1);
  if (paths.length !== strokes.length) return null;
  let result = paths.shift()!;
  while (paths.length) {
    let best = Infinity,
      choice = -1,
      reverse = false,
      prepend = false;
    for (let i = 0; i < paths.length; i++) {
      const p = paths[i],
        pairs = [
          [distance(result.at(-1)!, p[0]), false, false],
          [distance(result.at(-1)!, p.at(-1)!), true, false],
          [distance(result[0], p.at(-1)!), false, true],
          [distance(result[0], p[0]), true, true],
        ] as const;
      for (const [d, r, b] of pairs)
        if (d < best) {
          best = d;
          choice = i;
          reverse = r;
          prepend = b;
        }
    }
    if (best > tolerance) return null;
    let next = paths.splice(choice, 1)[0];
    if (reverse) next = next.reverse();
    result = prepend ? [...next, ...result] : [...result, ...next];
  }
  return resample(result, 256);
}
function solve(matrix: number[][], rhs: number[]): number[] | null {
  const n = rhs.length,
    a = matrix.map((row, i) => [...row, rhs[i]]);
  for (let k = 0; k < n; k++) {
    let pivot = k;
    for (let i = k + 1; i < n; i++) if (Math.abs(a[i][k]) > Math.abs(a[pivot][k])) pivot = i;
    if (Math.abs(a[pivot][k]) < 1e-10) return null;
    [a[k], a[pivot]] = [a[pivot], a[k]];
    const d = a[k][k];
    for (let j = k; j <= n; j++) a[k][j] /= d;
    for (let i = 0; i < n; i++) {
      if (i === k) continue;
      const f = a[i][k];
      for (let j = k; j <= n; j++) a[i][j] -= f * a[k][j];
    }
  }
  return a.map((row) => row[n]);
}
function leastSquares(rows: number[][], rhs: number[]) {
  const n = rows[0].length,
    m = Array.from({ length: n }, () => Array(n).fill(0) as number[]),
    b = Array(n).fill(0) as number[];
  rows.forEach((r, i) => {
    for (let j = 0; j < n; j++) {
      b[j] += r[j] * rhs[i];
      for (let k = 0; k < n; k++) m[j][k] += r[j] * r[k];
    }
  });
  return solve(m, b);
}
function box(points: XY[]) {
  const xs = points.map((p) => p[0]),
    ys = points.map((p) => p[1]),
    x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y;
  return { x, y, w, h, span: Math.max(w, h) };
}
function segmentCrossing(a: XY, b: XY, c: XY, d: XY): XY | null {
  const u = sub(b, a),
    v = sub(d, c),
    den = cross(u, v);
  if (Math.abs(den) < 1e-8) return null;
  const delta = sub(c, a),
    t = cross(delta, v) / den,
    q = cross(delta, u) / den;
  return t >= 0 && t <= 1 && q >= 0 && q <= 1 ? add(a, mul(u, t)) : null;
}
function seamMeeting(a: XY, b: XY, c: XY, d: XY, tolerance: number): XY | null {
  const crossing = segmentCrossing(a, b, c, d);
  if (crossing) return crossing;
  let best = tolerance,
    point: XY | null = null;
  for (const [p, u, v] of [
    [a, c, d],
    [b, c, d],
    [c, a, b],
    [d, a, b],
  ]) {
    const direction = sub(v, u),
      t = Math.max(0, Math.min(1, dot(sub(p, u), direction) / (dot(direction, direction) || 1))),
      q = add(u, mul(direction, t)),
      gap = distance(p, q);
    if (gap < best) {
      best = gap;
      point = mul(add(p, q), 0.5);
    }
  }
  return point;
}
/** A short overlap at the seam is common when completing a loop with a stylus. */
function closedContour(path: XY[], zoom: number): XY[] | null {
  const span = box(path).span,
    total = pathLength(path);
  if (span < 1) return null;
  if (distance(path[0], path.at(-1)!) <= Math.max(3 / zoom, span * 0.025))
    return resample([...path, path[0]], 256);
  const cumulative = [0];
  for (let i = 1; i < path.length; i++) cumulative.push(cumulative[i - 1] + distance(path[i], path[i - 1]));
  let best: XY[] | null = null,
    bestLength = 0,
    bestScore = -Infinity;
  for (let i = 0; i < path.length - 2 && cumulative[i] < total * 0.23; i++)
    for (let j = path.length - 2; j > i + 2 && cumulative[j] > total * 0.77; j--) {
      const point = seamMeeting(path[i], path[i + 1], path[j], path[j + 1], Math.max(4 / zoom, span * 0.015));
      if (!point) continue;
      const length =
        cumulative[j] - cumulative[i + 1] + distance(point, path[i + 1]) + distance(path[j], point);
      if (length < total * 0.8) continue;
      const candidate = [point, ...path.slice(i + 1, j + 1), point],
        area =
          Math.abs(
            candidate.reduce((sum, p, k) => sum + cross(p, candidate[(k + 1) % candidate.length]), 0),
          ) / 2,
        score = area / (length * length);
      if (score < bestScore - 1e-7 || (Math.abs(score - bestScore) < 1e-7 && length <= bestLength)) continue;
      best = candidate;
      bestLength = length;
      bestScore = score;
    }
  if (best) return resample(best, 256);
  // A small opening is measured against the figure itself, without a fixed pixel cap.
  const gap = distance(path[0], path.at(-1)!);
  return gap <= Math.max(8 / zoom, span * 0.29) ? resample([...path, path[0]], 256) : null;
}
type RoundFit = {
  type: "circle" | "ellipse";
  center: XY;
  rx: number;
  ry: number;
  angle: number;
  error: number;
};
function roundFits(points: XY[]): RoundFit[] {
  const { x, y, w, h, span } = box(points),
    origin: XY = [x + w / 2, y + h / 2],
    scale = span / 2,
    p = points.map((q) => mul(sub(q, origin), 1 / scale));
  const fits: RoundFit[] = [],
    circle = leastSquares(
      p.map(([x, y]) => [x, y, 1]),
      p.map(([x, y]) => x * x + y * y),
    );
  if (circle) {
    const center: XY = [circle[0] / 2, circle[1] / 2],
      r = p.reduce((n, q) => n + distance(q, center), 0) / p.length,
      error = Math.sqrt(p.reduce((n, q) => n + (distance(q, center) - r) ** 2, 0) / p.length) / r;
    if (r > 0)
      fits.push({
        type: "circle",
        center: add(origin, mul(center, scale)),
        rx: r * scale,
        ry: r * scale,
        angle: 0,
        error,
      });
  }
  const ellipse = leastSquares(
    p.map(([x, y]) => [x * x, x * y, y * y, x, y]),
    p.map(() => 1),
  );
  if (ellipse) {
    const [A, B, C, D, E] = ellipse,
      det = A * C - (B * B) / 4;
    if (A > 0 && C > 0 && det > 1e-7) {
      const center: XY = [((B * E) / 2 - C * D) / (2 * det), ((B * D) / 2 - A * E) / (2 * det)],
        value = 1 + A * center[0] ** 2 + B * center[0] * center[1] + C * center[1] ** 2,
        delta = Math.hypot(A - C, B),
        lo = (A + C - delta) / 2,
        hi = (A + C + delta) / 2,
        rx = Math.sqrt(value / lo),
        ry = Math.sqrt(value / hi),
        angle = 0.5 * Math.atan2(B, A - C) + Math.PI / 2,
        u: XY = [Math.cos(angle), Math.sin(angle)],
        v = perpendicular(u);
      if (Number.isFinite(rx) && Number.isFinite(ry) && ry > 0 && rx / ry < 6) {
        const error = Math.sqrt(
          p.reduce((n, q) => {
            const d = sub(q, center),
              r = Math.hypot(dot(d, u) / rx, dot(d, v) / ry);
            return n + (r - 1) ** 2;
          }, 0) / p.length,
        );
        fits.push({
          type: "ellipse",
          center: add(origin, mul(center, scale)),
          rx: rx * scale,
          ry: ry * scale,
          angle,
          error,
        });
      }
    }
  }
  return fits;
}
function winding(points: XY[], center: XY) {
  let signed = 0,
    absolute = 0;
  for (let i = 1; i < points.length; i++) {
    const a = sub(points[i - 1], center),
      b = sub(points[i], center),
      turn = Math.atan2(cross(a, b), dot(a, b));
    signed += turn;
    absolute += Math.abs(turn);
  }
  return { signed: Math.abs(signed), absolute };
}
/** Straight sides and concentrated corners distinguish a polygon from a lumpy oval. */
function polygonEvidence(points: XY[], vertices: XY[], span: number, zoom: number) {
  if (vertices.length < 3 || vertices.length > 12 || !simplePolygon(vertices)) return false;
  const path = points.slice(0, -1),
    indices = vertices.map((v) => path.findIndex((p) => p === v));
  if (indices.some((i) => i < 0)) return false;
  let error = 0,
    count = 0,
    sharp = 0;
  for (let i = 0; i < vertices.length; i++) {
    const from = indices[i],
      to = indices[(i + 1) % vertices.length],
      part = to > from ? path.slice(from, to + 1) : [...path.slice(from), ...path.slice(0, to + 1)],
      a = vertices[i],
      b = vertices[(i + 1) % vertices.length];
    if (distance(a, b) < span * 0.065) return false;
    const e = lineError(part, a, b);
    error += e * e * part.length;
    count += part.length;
    const k = indices[i],
      window = Math.max(2, Math.round(path.length * (vertices.length >= 8 ? 0.027 : 0.013))),
      before = path[(k - window + path.length) % path.length],
      after = path[(k + window) % path.length],
      u = sub(a, before),
      v = sub(after, a),
      turn = Math.abs(Math.atan2(cross(u, v), dot(u, v)));
    if (turn > 0.32) sharp++;
  }
  return sharp >= vertices.length - 1 && Math.sqrt(error / count) <= Math.max(1.6 / zoom, span * 0.013);
}
function closedSpec(points: XY[], zoom: number): GeoSpec | null {
  const { w, h, span } = box(points),
    length = pathLength(points),
    area = Math.abs(points.reduce((sum, p, i) => sum + cross(p, points[(i + 1) % points.length]), 0)) / 2;
  if (area < span * span * 0.003) return null;
  if (Math.min(w, h) * zoom < 42 || length < span * 2.15 || length > span * 5.2) return null;
  const vertices = corners(points, span * 0.05);
  // Shallow turns on 9–12 sided shapes need finer corner detection.
  const fine = corners(points, span * 0.022);
  if (fine.length >= 5 && polygonEvidence(points, fine, span, zoom)) {
    const radial = radialSpec(fine);
    if (radial) return radial;
  }
  const polygon = polygonEvidence(points, vertices, span, zoom);
  if (polygon) {
    const candidate = polygonSpec(vertices),
      resolved = resolveGeometry(
        { id: "candidate", kind: "geometry", x: 0, y: 0, size: 1, color: "#2d50ff", geometry: candidate },
        new Map(),
      );
    if (
      resolved &&
      validGeometry(
        { id: "candidate", kind: "geometry", x: 0, y: 0, size: 1, color: "#2d50ff", geometry: candidate },
        new Map(),
      ) &&
      resolved.vertices.every((p) => vertices.some((v) => distance(p, v) < span * 0.16))
    )
      return candidate;
  }
  const fits = roundFits(points),
    circle = fits.find((f) => f.type === "circle"),
    ellipse = fits.find((f) => f.type === "ellipse");
  const fit =
    circle &&
    circle.error < 0.16 &&
    (!ellipse || ellipse.rx / ellipse.ry < 1.18 || circle.error < ellipse.error + 0.025)
      ? circle
      : ellipse && ellipse.error < 0.13
        ? ellipse
        : null;
  if (!fit) return null;
  const turn = winding(points, fit.center);
  if (turn.signed < Math.PI * 1.9 || turn.signed > Math.PI * 2.1 || turn.absolute > Math.PI * 2.65)
    return null;
  // Conspicuous corners belong to a polygon, even if its vertices fit a circle.
  if (vertices.length <= 4) return null;
  return fit.type === "circle"
    ? { type: "circle", handles: [fit.center, add(fit.center, [fit.rx, 0])] }
    : {
        type: "ellipse",
        handles: [
          fit.center,
          add(fit.center, [Math.cos(fit.angle) * fit.rx, Math.sin(fit.angle) * fit.rx]),
          add(fit.center, [-Math.sin(fit.angle) * fit.ry, Math.cos(fit.angle) * fit.ry]),
        ],
      };
}

export function recognizeShape(strokes: BoardItem[], zoom = 1, allowOpen = true): BoardItem | null {
  const first = strokes[0];
  if (!first || !Number.isFinite(zoom) || zoom <= 0) return null;
  const path = joinedShapePath(strokes, 18 / zoom);
  if (!path || path.length < 3) return null;
  const { span } = box(path),
    length = pathLength(path);
  if (span * zoom < 36 || length * zoom < 45) return null;
  const a = path[0],
    b = path.at(-1)!,
    chord = distance(a, b),
    direction = unit(sub(b, a)),
    deviation = Math.max(...path.map((p) => Math.abs(cross(sub(p, a), direction))));
  let spec: GeoSpec | null =
    allowOpen &&
    chord * zoom >= 32 &&
    chord > span * 0.85 &&
    length / chord < 1.25 &&
    lineError(path, a, b) <= Math.max(2.2 / zoom, chord * 0.05) &&
    deviation <= Math.max(5 / zoom, chord * 0.11)
      ? { type: "segment", handles: [a, b] }
      : null;
  if (!spec) {
    const closed = closedContour(path, zoom);
    spec = closed ? closedSpec(closed, zoom) : null;
  }
  if (!spec) return null;
  return {
    id: crypto.randomUUID(),
    kind: "geometry",
    x: 0,
    y: 0,
    color: first.color,
    size: first.size,
    geometry: cleanGeometry(spec),
  };
}
export class ShapeRecognitionQueue {
  private strokes: BoardItem[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private zoom = 1;
  private enabled = false;
  private allowOpen = true;
  private convert: (strokes: BoardItem[], shape: BoardItem) => void;
  constructor(convert: (strokes: BoardItem[], shape: BoardItem) => void) {
    this.convert = convert;
  }
  configure(enabled: boolean, allowOpen = true) {
    if (enabled !== this.enabled || allowOpen !== this.allowOpen) this.cancel();
    this.enabled = enabled;
    this.allowOpen = allowOpen;
  }
  pause() {
    clearTimeout(this.timer);
  }
  resume() {
    this.pause();
    if (this.strokes.length) this.timer = setTimeout(() => this.flush(), 900);
  }
  add(stroke: BoardItem, zoom = 1) {
    if (!this.enabled || (stroke.brush && stroke.brush !== "pen")) return false;
    this.pause();
    if (this.strokes.length && !joinedShapePath([...this.strokes, stroke], 18 / zoom)) this.flush();
    this.strokes.push(stroke);
    this.zoom = zoom;
    const shape = recognizeShape(this.strokes, zoom, false);
    if (shape && this.isComplete(zoom)) {
      this.convert(this.strokes, shape);
      this.strokes = [];
      return true;
    }
    this.resume();
    return false;
  }
  private isComplete(zoom: number) {
    if (this.strokes.length === 1) return true;
    // An unclosed chain can still be missing a short final side. Allow the
    // wider handwriting gap only after the pause, not between consecutive sides.
    const path = joinedShapePath(this.strokes, 18 / zoom);
    return !!path && distance(path[0], path.at(-1)!) <= Math.max(10 / zoom, box(path).span * 0.08);
  }
  flush() {
    this.pause();
    const source = this.strokes;
    this.strokes = [];
    const shape = recognizeShape(source, this.zoom, this.allowOpen);
    if (shape) this.convert(source, shape);
  }
  cancel() {
    this.pause();
    this.strokes = [];
  }
}
