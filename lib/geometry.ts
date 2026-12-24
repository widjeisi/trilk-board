import { currentLanguage, measurement } from "./language.ts";
import { seriesColor } from "./appearance.ts";
import { EPS, add, sub, mul, dot, cross, norm, unit, perp, mid } from "./geometry-vectors.ts";
export { add, sub, mul, dot, cross, norm } from "./geometry-vectors.ts";
import {
  constructionMarks,
  drawConstructionMarks,
  markGroups,
  type MarkSpec,
  type Mark,
} from "./construction-marks.ts";
import type { BoardItem } from "./board";
export type XY = [number, number];
export const REGULAR_POLYGONS = [
  "pentagon",
  "hexagon",
  "heptagon",
  "octagon",
  "nonagon",
  "decagon",
  "hendecagon",
  "dodecagon",
] as const;
export const TRIANGLE_SHAPES = [
  "triangle",
  "triangle-isosceles",
  "triangle-equilateral",
  "triangle-right",
] as const;
export const TRIANGLE_TOOLS = [
  "median",
  "altitude",
  "midline",
  "triangle-bisector",
  "centroid",
  "orthocenter",
  "incircle",
  "circumcircle",
] as const;
const CIRCLE_TOOLS = ["chord", "tangent"] as const;
export const GEO_TYPES = [
  ...REGULAR_POLYGONS,
  "star",
  ...TRIANGLE_TOOLS,
  ...CIRCLE_TOOLS,
  "circle",
  "square",
  "rectangle",
  "rhombus",
  ...TRIANGLE_SHAPES,
  "parallelogram",
  "trapezoid",
  "trapezoid-isosceles",
  "trapezoid-right",
  "point",
  "line",
  "segment",
  "parallel",
  "perpendicular",
  "ellipse",
  "polygon",
  "angle",
  "center",
  "midpoint",
  "angle-bisector",
  "perp-bisector",
  "intersection",
  "segment-mark",
  "length",
  "radius",
  "diameter",
] as const;
export type GeoType = (typeof GEO_TYPES)[number];
export type EdgeRef = { itemId: string; edge: number };
type VertexRef = { itemId: string; vertex: number };
export type GeoParent = { itemId: string; edge?: number; vertex?: number };
export const ANNOTATION_TYPES: GeoType[] = [
  ...TRIANGLE_TOOLS,
  ...CIRCLE_TOOLS,
  "angle",
  "center",
  "midpoint",
  "angle-bisector",
  "perp-bisector",
  "intersection",
  "segment-mark",
  "length",
  "radius",
  "diameter",
];
export type GeoSpec = {
  type: GeoType;
  relativeDirection?: boolean;
  handles: XY[];
  flip?: number;
  source?: EdgeRef;
  through?: VertexRef;
  ends?: [VertexRef | null, VertexRef | null];
  refs?: (VertexRef | null)[];
  parents?: GeoParent[];
  marks?: number;
  showValue?: boolean;
  branch?: number;
};
export type ItemMap = ReadonlyMap<string, BoardItem>;
export type Rect = { x: number; y: number; w: number; h: number };
type ResolvedGeo = {
  kind: "polygon" | "circle" | "line" | "segment" | "point" | "ellipse" | "angle" | "mark";
  vertices: XY[];
  handles: XY[];
  radius?: number;
  radii?: XY;
  rotation?: number;
  label?: { at: XY; text: string };
  paths?: XY[][];
  marking?: MarkSpec;
  editable: boolean[];
};
export const GEO_LABELS: Record<GeoType, string> = {
  pentagon: "Пятиугольник",
  hexagon: "Шестиугольник",
  heptagon: "Семиугольник",
  octagon: "Восьмиугольник",
  nonagon: "Девятиугольник",
  decagon: "Десятиугольник",
  hendecagon: "Одиннадцатиугольник",
  dodecagon: "Двенадцатиугольник",
  star: "Пятиконечная звезда",
  median: "Медиана",
  altitude: "Высота",
  midline: "Средняя линия",
  "triangle-bisector": "Биссектриса треугольника",
  centroid: "Центр тяжести",
  orthocenter: "Ортоцентр",
  incircle: "Вписанная окружность",
  circumcircle: "Описанная окружность",
  chord: "Хорда",
  tangent: "Касательная",
  circle: "Окружность",
  square: "Квадрат",
  rectangle: "Прямоугольник",
  rhombus: "Ромб",
  triangle: "Произвольный треугольник",
  "triangle-isosceles": "Равнобедренный треугольник",
  "triangle-equilateral": "Равносторонний треугольник",
  "triangle-right": "Прямоугольный треугольник",
  parallelogram: "Параллелограмм",
  trapezoid: "Произвольная трапеция",
  "trapezoid-isosceles": "Равнобедренная трапеция",
  "trapezoid-right": "Прямоугольная трапеция",
  point: "Точка",
  line: "Прямая",
  segment: "Отрезок",
  parallel: "Параллельная прямая",
  perpendicular: "Перпендикулярная прямая",
  ellipse: "Эллипс",
  polygon: "Многоугольник",
  angle: "Отметка угла",
  center: "Центр окружности",
  midpoint: "Середина отрезка",
  "angle-bisector": "Биссектриса",
  "perp-bisector": "Серединный перпендикуляр",
  intersection: "Пересечение",
  "segment-mark": "Равные отрезки",
  length: "Длина отрезка",
  radius: "Радиус",
  diameter: "Диаметр",
};
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7;
const validId = (v: unknown) => typeof v === "string" && /^[\w-]{1,80}$/.test(v);
export function isTriangleShape(type: GeoType): type is (typeof TRIANGLE_SHAPES)[number] {
  return TRIANGLE_SHAPES.some((shape) => shape === type);
}
export function isTriangleTool(type: GeoType): type is (typeof TRIANGLE_TOOLS)[number] {
  return TRIANGLE_TOOLS.some((t) => type === t);
}
export function regularSides(type: GeoType) {
  const index = REGULAR_POLYGONS.findIndex((t) => t === type);
  return index < 0 ? 0 : index + 5;
}
// The second handle fixes both the radius and rotation.
export function radialVertices(center: XY, rim: XY, count: number, star = false): XY[] {
  const axis = sub(rim, center);
  return Array.from({ length: count }, (_, i) => {
    const angle = (i * 2 * Math.PI) / count;
    return add(
      center,
      mul(add(mul(axis, Math.cos(angle)), mul(perp(axis), Math.sin(angle))), star && i % 2 ? 0.45 : 1),
    );
  });
}
function handleCount(type: GeoType, provided: number) {
  if (type === "polygon") return provided;
  if (type === "trapezoid") return 4;
  if (["angle", "angle-bisector"].includes(type)) return 3;
  if (
    regularSides(type) ||
    [
      "star",
      "chord",
      "midpoint",
      "perp-bisector",
      "length",
      "segment-mark",
      "circle",
      "square",
      "triangle-equilateral",
      "line",
      "segment",
    ].includes(type)
  )
    return 2;
  if (ANNOTATION_TYPES.includes(type) || ["point", "parallel", "perpendicular"].includes(type)) return 1;
  return 3;
}
export function cleanGeometry(raw: GeoSpec): GeoSpec {
  if (
    !raw ||
    !GEO_TYPES.includes(raw.type) ||
    !Array.isArray(raw.handles) ||
    raw.handles.some((p) => !Array.isArray(p) || p.length !== 2 || !p.every(finite))
  )
    throw Error("Некорректная геометрия");
  const count = handleCount(raw.type, raw.handles.length);
  if (raw.type === "polygon" && (count < 3 || count > 12)) throw Error("Допустимо от 3 до 12 вершин");
  if (raw.handles.length !== count) throw Error("Некорректное число опорных точек");
  const g: GeoSpec = {
    type: raw.type,
    handles: raw.handles.map((p) => [...p]),
    flip: raw.flip === -1 ? -1 : 1,
  };
  if ((g.type === "radius" || g.type === "diameter") && raw.relativeDirection === true) {
    if (norm(g.handles[0]) < EPS) throw Error("Не задано направление радиуса");
    g.relativeDirection = true;
  }
  if (g.type === "parallel" || g.type === "perpendicular") {
    if (
      !raw.source ||
      !validId(raw.source.itemId) ||
      !Number.isInteger(raw.source.edge) ||
      raw.source.edge < 0 ||
      raw.source.edge > 20
    )
      throw Error("Исходная прямая не указана");
    g.source = { ...raw.source };
    if (raw.through) {
      if (
        !validId(raw.through.itemId) ||
        !Number.isInteger(raw.through.vertex) ||
        raw.through.vertex < 0 ||
        raw.through.vertex > 20
      )
        throw Error("Некорректная опорная точка");
      g.through = { ...raw.through };
    }
  }
  if (raw.ends && ["line", "segment"].includes(g.type)) {
    if (
      !Array.isArray(raw.ends) ||
      raw.ends.length !== 2 ||
      raw.ends.some(
        (r) =>
          r !== null && (!validId(r.itemId) || !Number.isInteger(r.vertex) || r.vertex < 0 || r.vertex > 20),
      )
    )
      throw Error("Некорректные точки прямой");
    g.ends = raw.ends.map((r) => (r ? { ...r } : null)) as [VertexRef | null, VertexRef | null];
  }
  if (raw.refs) {
    if (
      !Array.isArray(raw.refs) ||
      raw.refs.length !== count ||
      raw.refs.some(
        (r) =>
          r !== null && (!validId(r.itemId) || !Number.isInteger(r.vertex) || r.vertex < 0 || r.vertex > 20),
      )
    )
      throw Error("Некорректные опорные точки");
    g.refs = raw.refs.map((r) => (r ? { ...r } : null));
  }
  if (raw.parents) {
    if (
      !Array.isArray(raw.parents) ||
      raw.parents.length < 1 ||
      raw.parents.length > 2 ||
      raw.parents.some(
        (r) =>
          !r ||
          !validId(r.itemId) ||
          (r.edge !== undefined && (!Number.isInteger(r.edge) || r.edge < 0 || r.edge > 20)),
      )
    )
      throw Error("Некорректные исходные фигуры");
    g.parents = raw.parents.map((r) => ({ ...r }));
  }
  if (isTriangleTool(g.type)) {
    const parent = g.parents?.[0];
    // Keep the edge alias for boards and clients created before vertex was explicit.
    const vertex = parent?.vertex ?? parent?.edge;
    if (
      g.parents?.length !== 1 ||
      !parent ||
      vertex === undefined ||
      !Number.isInteger(vertex) ||
      vertex < 0 ||
      vertex > 2 ||
      (parent.edge !== undefined && parent.edge !== vertex)
    )
      throw Error("Укажите вершину треугольника");
    parent.vertex = vertex;
    parent.edge = vertex;
  }
  if (
    (["center", "radius", "diameter", ...CIRCLE_TOOLS].includes(g.type) && g.parents?.length !== 1) ||
    (g.type === "intersection" && g.parents?.length !== 2)
  )
    throw Error("Выберите исходную фигуру");
  g.marks = [1, 2, 3].includes(raw.marks || 0) ? raw.marks : 1;
  g.showValue = raw.showValue !== false;
  g.branch = raw.branch === 1 ? 1 : 0;
  return normalize(g);
}
function normalize(g: GeoSpec): GeoSpec {
  const h = g.handles.map((p) => [...p] as XY);
  const [a, b, c, d] = h;
  if (["rectangle", "triangle-right", "ellipse"].includes(g.type) && c) {
    const n = perp(unit(sub(b, a)));
    h[2] = add(a, mul(n, dot(sub(c, a), n)));
  }
  if (["rhombus", "triangle-isosceles"].includes(g.type) && c) {
    const m = mid(a, b),
      n = perp(unit(sub(b, a)));
    h[2] = add(m, mul(n, dot(sub(c, m), n)));
  }
  if (g.type === "trapezoid") {
    const u = unit(sub(b, a)),
      n = perp(u),
      height = dot(sub(c, a), n),
      cAlong = dot(sub(c, a), u),
      dAlong = dot(sub(d, a), u);
    h[2] = add(a, add(mul(u, Math.max(cAlong, dAlong + EPS)), mul(n, height)));
    h[3] = add(a, add(mul(u, Math.min(cAlong - EPS, dAlong)), mul(n, height)));
  }
  if (g.type === "trapezoid-isosceles" || g.type === "trapezoid-right") {
    const u = unit(sub(b, a)),
      n = perp(u),
      min = g.type === "trapezoid-isosceles" ? norm(sub(b, a)) / 2 : 0;
    h[2] = add(a, add(mul(u, Math.max(min + EPS, dot(sub(c, a), u))), mul(n, dot(sub(c, a), n))));
  }
  return { ...g, handles: h };
}
export function makeGeometry(type: GeoType, a: XY, b: XY): BoardItem {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    sx = Math.sign(dx) || 1,
    sy = Math.sign(dy) || 1;
  let handles: XY[] = [
      [0, 0],
      [dx, dy],
    ],
    flip = 1;
  if (ANNOTATION_TYPES.includes(type))
    handles = ["angle", "angle-bisector"].includes(type)
      ? [
          [0, 0],
          [dx, 0],
          [dx, dy],
        ]
      : handleCount(type, 0) === 2
        ? [
            [0, 0],
            [dx, dy],
          ]
        : [[0, 0]];
  if (type === "ellipse")
    handles = [
      [dx / 2, dy / 2],
      [dx, dy / 2],
      [dx / 2, dy],
    ];
  if (type === "polygon")
    handles = [
      [0, 0],
      [dx, 0],
      [dx, dy],
      [0, dy],
    ];
  if (type === "point" || type === "parallel" || type === "perpendicular") handles = [[0, 0]];
  if (type === "square") {
    const s = Math.max(Math.abs(dx), Math.abs(dy));
    handles = [
      [0, 0],
      [sx * s, sy * s],
    ];
  }
  if (type === "rectangle")
    handles = [
      [0, 0],
      [dx, 0],
      [0, dy],
    ];
  if (type === "rhombus")
    handles = [
      [0, dy / 2],
      [dx, dy / 2],
      [dx / 2, 0],
    ];
  if (type === "triangle" || type === "triangle-isosceles" || type === "triangle-right") {
    // A horizontal or vertical gesture can specify a side instead of a bounding box.
    const apex = type === "triangle" ? 0.27 : type === "triangle-isosceles" ? 0.5 : 0;
    if (Math.abs(dy) < Math.abs(dx) * 0.02) {
      handles = [
        [0, 0],
        [dx, 0],
        [dx * apex, -Math.abs(dx) * 0.75],
      ];
    } else {
      const width = Math.abs(dx) < Math.abs(dy) * 0.02 ? Math.abs(dy) : dx;
      handles = [
        [0, dy],
        [width, dy],
        [width * apex, 0],
      ];
    }
  }
  if (type === "triangle-equilateral") {
    const side = Math.max(Math.abs(dx), (Math.abs(dy) * 2) / Math.sqrt(3)),
      height = (sy * side * Math.sqrt(3)) / 2;
    handles = [
      [0, height],
      [sx * side, height],
    ];
    flip = -sx * sy;
  }
  if (type === "parallelogram")
    handles = [
      [0, dy],
      [dx * 0.75, dy],
      [dx * 0.25, 0],
    ];
  if (type.startsWith("trapezoid")) {
    const left = Math.min(0, dx),
      top = Math.min(0, dy),
      width = Math.abs(dx),
      bottom = Math.max(0, dy);
    handles = [
      [left, bottom],
      [left + width, bottom],
      [left + width * (type === "trapezoid" ? 0.85 : type === "trapezoid-isosceles" ? 0.75 : 0.7), top],
    ];
    if (type === "trapezoid") handles.push([left + width * 0.25, top]);
  }
  return {
    id: crypto.randomUUID(),
    kind: "geometry",
    x: a[0],
    y: a[1],
    color: "#2d50ff",
    size: 2,
    geometry: { type, handles, flip },
  };
}
export function resolveGeometry(item: BoardItem, all: ItemMap, seen = new Set<string>()): ResolvedGeo | null {
  const g = item.geometry;
  if (item.kind !== "geometry" || !g || seen.has(item.id)) return null;
  const visited = new Set(seen).add(item.id),
    offset: XY = [item.x, item.y];
  const h = g.handles.map((p) => add(p, offset));
  if (g.ends) {
    for (let i = 0; i < 2; i++) {
      const ref = g.ends[i];
      if (!ref) continue;
      const target = all.get(ref.itemId);
      if (!target) return null;
      const point = anchors(target, all, visited)[ref.vertex];
      if (!point) return null;
      h[i] = point;
    }
  }
  if (g.refs) {
    for (let i = 0; i < h.length; i++) {
      const r = g.refs[i];
      if (r) {
        const target = all.get(r.itemId),
          p = target && anchors(target, all, visited)[r.vertex];
        if (!p) return null;
        h[i] = p;
      }
    }
  }
  if (ANNOTATION_TYPES.includes(g.type)) return resolveAnnotation(item, h, all, visited);
  const [a, b, c, d] = h;
  let vertices = h,
    kind: ResolvedGeo["kind"] = "polygon";
  if (g.type === "parallel" || g.type === "perpendicular") {
    if (!g.source) return null;
    const edge = resolveEdge(g.source, all, visited);
    if (!edge) return null;
    let anchor = a;
    if (g.through) {
      const target = all.get(g.through.itemId);
      if (!target) return null;
      const points = anchors(target, all, visited);
      anchor = points[g.through.vertex];
      if (!anchor) return null;
    }
    const dir = unit(sub(edge.b, edge.a)),
      direction = g.type === "perpendicular" ? perp(dir) : dir;
    return {
      kind: "line",
      vertices: [anchor, add(anchor, mul(direction, 160))],
      handles: [anchor],
      editable: [!g.through],
      marking: {
        kind: g.type === "parallel" ? "parallel" : "normal",
        anchor,
        a: edge.a,
        b: edge.b,
        infinite: edge.infinite,
      },
    };
  }
  if (g.type === "star" || regularSides(g.type))
    vertices = radialVertices(a, b, regularSides(g.type) || 10, g.type === "star");
  if (g.type === "point") kind = "point";
  if (g.type === "ellipse")
    return {
      kind: "ellipse",
      vertices: h,
      handles: h,
      radii: [norm(sub(b, a)), norm(sub(c, a))],
      rotation: Math.atan2(b[1] - a[1], b[0] - a[0]),
      editable: [true, true, true],
    };
  if (g.type === "circle")
    return { kind: "circle", vertices: h, handles: h, radius: norm(sub(b, a)), editable: [true, true] };
  if (g.type === "line" || g.type === "segment") kind = g.type;
  if (g.type === "square") {
    const m = mid(a, b),
      v = perp(sub(a, m));
    vertices = [a, add(m, v), b, sub(m, v)];
  }
  if (g.type === "rectangle" || g.type === "parallelogram") vertices = [a, b, add(b, sub(c, a)), c];
  if (g.type === "rhombus") vertices = [a, c, b, sub(add(a, b), c)];
  if (g.type === "triangle-equilateral")
    vertices = [a, b, add(mid(a, b), mul(perp(sub(b, a)), (Math.sqrt(3) / 2) * (g.flip || 1)))];
  if (g.type === "trapezoid-isosceles") {
    const m = mid(a, b),
      u = unit(sub(b, a)),
      delta = sub(c, m);
    vertices = [a, b, c, sub(c, mul(u, 2 * dot(delta, u)))];
  }
  if (g.type === "trapezoid-right") {
    const n = perp(unit(sub(b, a)));
    vertices = [a, b, c, add(a, mul(n, dot(sub(c, a), n)))];
  }
  if (g.type === "trapezoid") vertices = [a, b, c, d];
  return { kind, vertices, handles: h, editable: h.map((_, i) => !g.ends?.[i]) };
}
function anchors(item: BoardItem, all: ItemMap, seen = new Set<string>()): XY[] {
  if (item.kind === "geometry") return resolveGeometry(item, all, seen)?.vertices || [];
  if (item.kind === "rect")
    return [
      [item.x, item.y],
      [item.x + (item.w || 0), item.y],
      [item.x + (item.w || 0), item.y + (item.h || 0)],
      [item.x, item.y + (item.h || 0)],
    ];
  if (item.kind === "arrow")
    return [
      [item.x, item.y],
      [item.x + (item.w || 0), item.y + (item.h || 0)],
    ];
  return [];
}
export function resolveEdge(
  ref: EdgeRef,
  all: ItemMap,
  seen = new Set<string>(),
): { a: XY; b: XY; infinite: boolean } | null {
  const item = all.get(ref.itemId);
  if (!item) return null;
  if (item.kind === "geometry") {
    const g = resolveGeometry(item, all, seen);
    if (!g || !["line", "segment", "polygon"].includes(g.kind)) return null;
    if (g.kind === "line" || g.kind === "segment") {
      if (ref.edge !== 0) return null;
      return norm(sub(g.vertices[1], g.vertices[0])) > EPS
        ? { a: g.vertices[0], b: g.vertices[1], infinite: g.kind === "line" }
        : null;
    }
  }
  const points = anchors(item, all, seen);
  if (points.length < 2 || ref.edge >= points.length || (item.kind === "arrow" && ref.edge !== 0))
    return null;
  const a = points[ref.edge],
    b = points[(ref.edge + 1) % points.length];
  return norm(sub(b, a)) > EPS ? { a, b, infinite: false } : null;
}
export function lineDistance(p: XY, a: XY, b: XY, infinite = false) {
  const d = sub(b, a),
    n = dot(d, d);
  if (n < EPS * EPS) return norm(sub(p, a));
  let t = dot(sub(p, a), d) / n;
  if (!infinite) t = Math.max(0, Math.min(1, t));
  return norm(sub(p, add(a, mul(d, t))));
}
export function pickEdge(p: XY, all: ItemMap, tolerance: number): EdgeRef | null {
  let best: EdgeRef | null = null,
    min = tolerance;
  for (const item of [...all.values()].reverse()) {
    const g = item.kind === "geometry" ? resolveGeometry(item, all) : null;
    const count =
      g?.kind === "polygon"
        ? g.vertices.length
        : g?.kind === "line" || g?.kind === "segment" || item.kind === "arrow"
          ? 1
          : item.kind === "rect"
            ? 4
            : 0;
    for (let edge = 0; edge < count; edge++) {
      const e =
        g?.kind === "polygon"
          ? { a: g.vertices[edge], b: g.vertices[(edge + 1) % count], infinite: false }
          : resolveEdge({ itemId: item.id, edge }, all);
      if (!e) continue;
      const distance = lineDistance(p, e.a, e.b, e.infinite);
      if (distance < min) {
        min = distance;
        best = { itemId: item.id, edge };
      }
    }
  }
  return best;
}
export function pickAnchor(p: XY, all: ItemMap, tolerance: number): { point: XY; ref: VertexRef } | null {
  let best: { point: XY; ref: VertexRef } | null = null,
    min = tolerance;
  for (const item of [...all.values()].reverse())
    anchors(item, all).forEach((point, vertex) => {
      const d = norm(sub(point, p));
      if (d < min) {
        min = d;
        best = { point, ref: { itemId: item.id, vertex } };
      }
    });
  return best;
}
export function geometryBounds(item: BoardItem, all: ItemMap): Rect {
  const g = resolveGeometry(item, all);
  if (!g) return { x: item.x, y: item.y, w: 0, h: 0 };
  if (g.kind === "ellipse") {
    const [rx, ry] = g.radii!,
      r = g.rotation!,
      w = Math.hypot(rx * Math.cos(r), ry * Math.sin(r)),
      h = Math.hypot(rx * Math.sin(r), ry * Math.cos(r));
    return { x: g.vertices[0][0] - w, y: g.vertices[0][1] - h, w: w * 2, h: h * 2 };
  }
  if (g.kind === "circle")
    return {
      x: g.vertices[0][0] - g.radius!,
      y: g.vertices[0][1] - g.radius!,
      w: g.radius! * 2,
      h: g.radius! * 2,
    };
  const support =
    g.marking && (g.marking.kind === "halves" || g.marking.kind === "bisector") && g.marking.guide
      ? [g.marking.a, g.marking.b]
      : [];
  const pts = [
      ...support,
      ...(g.kind === "line" ? g.handles : g.paths?.flat() || g.vertices),
      ...(g.label
        ? ([
            [g.label.at[0] - 8, g.label.at[1] - 16],
            [g.label.at[0] + g.label.text.length * 8, g.label.at[1] + 5],
          ] as XY[])
        : []),
    ],
    xx = pts.map((p) => p[0]),
    yy = pts.map((p) => p[1]);
  return {
    x: Math.min(...xx),
    y: Math.min(...yy),
    w: Math.max(...xx) - Math.min(...xx),
    h: Math.max(...yy) - Math.min(...yy),
  };
}
export function geometryHit(item: BoardItem, p: XY, all: ItemMap, tolerance: number) {
  const g = resolveGeometry(item, all);
  if (!g) return false;
  if (g.label && norm(sub(p, g.label.at)) < Math.max(tolerance, g.label.text.length * 5)) return true;
  if (g.paths)
    return g.paths.some((path) => path.some((v, i) => i > 0 && lineDistance(p, path[i - 1], v) < tolerance));
  if (g.kind === "ellipse") {
    const d = sub(p, g.vertices[0]),
      r = g.rotation!,
      x = dot(d, [Math.cos(r), Math.sin(r)]),
      y = dot(d, [-Math.sin(r), Math.cos(r)]),
      v = Math.hypot(x / g.radii![0], y / g.radii![1]);
    return item.fill
      ? v < 1 + tolerance / Math.min(...g.radii!)
      : Math.abs(v - 1) * Math.min(...g.radii!) < tolerance;
  }
  if (g.kind === "circle")
    return item.fill
      ? norm(sub(p, g.vertices[0])) < g.radius! + tolerance
      : Math.abs(norm(sub(p, g.vertices[0])) - g.radius!) < tolerance;
  if (g.kind === "point") return norm(sub(p, g.vertices[0])) < tolerance + 3;
  const v = g.vertices;
  if (g.kind === "line" || g.kind === "segment")
    return lineDistance(p, v[0], v[1], g.kind === "line") < tolerance;
  // Interior selection is useful for moving a polygon; edges remain individually selectable for constructions.
  let inside = false;
  for (let i = 0, j = v.length - 1; i < v.length; j = i++) {
    if (lineDistance(p, v[j], v[i]) < tolerance) return true;
    if (
      v[i][1] > p[1] !== v[j][1] > p[1] &&
      p[0] < ((v[j][0] - v[i][0]) * (p[1] - v[i][1])) / (v[j][1] - v[i][1]) + v[i][0]
    )
      inside = !inside;
  }
  return inside;
}
export function moveGeometryHandle(item: BoardItem, index: number, world: XY): BoardItem {
  const g = item.geometry!;
  if (
    !g.handles[index] ||
    ANNOTATION_TYPES.includes(g.type) ||
    g.through ||
    g.ends?.[index] ||
    g.refs?.[index]
  )
    return item;
  const old = g.handles.map((p) => [...p] as XY),
    h = old.map((p) => [...p] as XY),
    next: XY = [world[0] - item.x, world[1] - item.y];
  if (
    (["rectangle", "triangle-right", "ellipse", "star"].includes(g.type) || regularSides(g.type)) &&
    index === 0
  ) {
    const delta = sub(next, h[0]);
    for (let i = 0; i < h.length; i++) h[i] = add(h[i], delta);
  } else h[index] = next;
  if (["rectangle", "triangle-right", "ellipse"].includes(g.type) && index === 1) {
    const height = dot(sub(old[2], old[0]), perp(unit(sub(old[1], old[0]))));
    h[2] = add(h[0], mul(perp(unit(sub(h[1], h[0]))), height));
  }
  if (["rhombus", "triangle-isosceles"].includes(g.type) && index < 2) {
    const height = dot(sub(old[2], mid(old[0], old[1])), perp(unit(sub(old[1], old[0]))));
    h[2] = add(mid(h[0], h[1]), mul(perp(unit(sub(h[1], h[0]))), height));
  }
  if (["trapezoid", "trapezoid-isosceles", "trapezoid-right"].includes(g.type) && index < 2) {
    const oldU = unit(sub(old[1], old[0])),
      oldN = perp(oldU),
      newU = unit(sub(h[1], h[0])),
      newN = perp(newU),
      scale = norm(sub(h[1], h[0])) / Math.max(EPS, norm(sub(old[1], old[0])));
    for (let i = 2; i < h.length; i++) {
      const delta = sub(old[i], old[0]);
      h[i] = add(h[0], add(mul(newU, dot(delta, oldU) * scale), mul(newN, dot(delta, oldN))));
    }
  }
  if (g.type === "trapezoid" && index >= 2) {
    const n = perp(unit(sub(h[1], h[0]))),
      other = index === 2 ? 3 : 2;
    h[other] = add(h[other], mul(n, dot(sub(h[index], h[other]), n)));
  }
  const spec = normalize({ ...g, handles: h });
  return { ...item, geometry: spec };
}
export function validGeometry(item: BoardItem, all: ItemMap) {
  const g = resolveGeometry(item, all);
  if (!g) return false;
  if (g.vertices.some((p) => !p.every(finite))) return false;
  if (g.kind === "ellipse") return g.radii!.every((v) => v > EPS);
  if (g.kind === "circle") return g.radius! > EPS;
  if (g.kind === "line" || g.kind === "segment") return norm(sub(g.vertices[1], g.vertices[0])) > EPS;
  if (g.kind === "polygon") {
    let area = 0;
    g.vertices.forEach((p, i) => (area += cross(p, g.vertices[(i + 1) % g.vertices.length])));
    return Math.abs(area) > EPS;
  }
  return true;
}
export function clipLine(a: XY, b: XY, rect: Rect): [XY, XY] | null {
  const d = sub(b, a);
  let lo = -Infinity,
    hi = Infinity;
  for (let axis = 0; axis < 2; axis++) {
    const min = axis === 0 ? rect.x : rect.y,
      max = min + (axis === 0 ? rect.w : rect.h);
    if (Math.abs(d[axis]) < EPS) {
      if (a[axis] < min || a[axis] > max) return null;
    } else {
      const t1 = (min - a[axis]) / d[axis],
        t2 = (max - a[axis]) / d[axis];
      lo = Math.max(lo, Math.min(t1, t2));
      hi = Math.min(hi, Math.max(t1, t2));
    }
  }
  return lo <= hi && Number.isFinite(lo) && Number.isFinite(hi)
    ? [add(a, mul(d, lo)), add(a, mul(d, hi))]
    : null;
}
// Compute decoration once per scene, independently of paint order, pan and zoom.
// Creation order keeps existing signs stable as new constructions are added.
export type RenderedGeometry = ResolvedGeo & { marks: Mark[]; annotationColor?: number };
export function geometryForDisplay(all: ItemMap) {
  const items = [...all.values()].filter((i) => i.kind === "geometry" && !i.fading);
  items.sort((a, b) => (a.created ?? 0) - (b.created ?? 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const groups = markGroups(
    items.some((i) => i.geometry?.type === "segment-mark" && (i.geometry.marks ?? 1) === 1),
  );
  const result = new Map<string, RenderedGeometry>();
  for (const item of items) {
    const g = resolveGeometry(item, all);
    if (!g) continue;
    let annotationColor: number | undefined;
    if (g.kind === "angle") {
      const [a, b, c] = g.vertices,
        u = sub(a, b),
        v = sub(c, b);
      const radians = Math.abs(Math.atan2(cross(u, v), dot(u, v)));
      groups.angle(radians);
      annotationColor = groups.angleColor(radians);
    } else if (item.geometry?.type === "segment-mark") {
      const [a, b] = g.vertices;
      annotationColor = groups.lengthColor(norm(sub(a, b)));
    }
    result.set(item.id, { ...g, annotationColor, marks: constructionMarks(g.marking, groups) });
  }
  return result;
}

export function drawGeometry(
  ctx: CanvasRenderingContext2D,
  item: BoardItem,
  all: ItemMap,
  viewport: Rect,
  labelBackground = "#f7f9ff",
  showMarks = true,
  display?: ReadonlyMap<string, RenderedGeometry>,
) {
  const g = display ? display.get(item.id) : resolveGeometry(item, all);
  if (!g) return;
  ctx.save();
  ctx.strokeStyle = item.color;
  ctx.fillStyle = item.color;
  ctx.lineWidth = item.size;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (g.kind === "angle" || item.geometry?.type === "segment-mark") {
    const key = (display ?? geometryForDisplay(all)).get(item.id)?.annotationColor ?? 0;
    ctx.strokeStyle = ctx.fillStyle = seriesColor(key);
  }
  if (showMarks && g.marking) {
    const marks = (display ?? geometryForDisplay(all)).get(item.id)?.marks ?? constructionMarks(g.marking);
    drawConstructionMarks(ctx, marks);
  }
  ctx.beginPath();
  if (g.paths) {
    for (const path of g.paths) {
      ctx.beginPath();
      path.forEach((p, i) => (i ? ctx.lineTo(...p) : ctx.moveTo(...p)));
      ctx.stroke();
    }
    drawLabel(ctx, g, labelBackground);
    ctx.restore();
    return;
  }
  if (g.kind === "ellipse") ctx.ellipse(...g.vertices[0], ...g.radii!, g.rotation!, 0, Math.PI * 2);
  else if (g.kind === "circle") ctx.arc(g.vertices[0][0], g.vertices[0][1], g.radius!, 0, Math.PI * 2);
  else if (g.kind === "point") {
    ctx.arc(g.vertices[0][0], g.vertices[0][1], Math.max(3, item.size + 1), 0, Math.PI * 2);
    ctx.fill();
    drawLabel(ctx, g, labelBackground);
    ctx.restore();
    return;
  } else {
    const pts = g.kind === "line" ? clipLine(g.vertices[0], g.vertices[1], viewport) : g.vertices;
    if (!pts) {
      ctx.restore();
      return;
    }
    pts.forEach((p, i) => (i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])));
    if (g.kind === "polygon") ctx.closePath();
  }
  if (item.fill && (g.kind === "polygon" || g.kind === "circle" || g.kind === "ellipse")) {
    ctx.save();
    ctx.globalAlpha = item.fillOpacity ?? 0.25;
    ctx.fillStyle = item.fill;
    ctx.fill();
    ctx.restore();
  }
  ctx.stroke();
  drawLabel(ctx, g, labelBackground);
  ctx.restore();
}
export function geometryPositionDependencies(g?: GeoSpec) {
  return [
    g?.through?.itemId,
    ...(g?.ends || []).map((r) => r?.itemId),
    ...(g?.refs || []).map((r) => r?.itemId),
    ...(g?.parents || []).map((r) => r.itemId),
  ].filter((r): r is string => !!r);
}
export function geometryDependencies(g?: GeoSpec) {
  return [
    g?.source?.itemId,
    g?.through?.itemId,
    ...(g?.ends || []).map((r) => r?.itemId),
    ...(g?.refs || []).map((r) => r?.itemId),
    ...(g?.parents || []).map((r) => r.itemId),
  ].filter((r): r is string => !!r);
}
export function dependentIds(root: string | string[], all: ItemMap) {
  const children = new Map<string, string[]>();
  for (const item of all.values())
    for (const id of geometryDependencies(item.geometry)) {
      let list = children.get(id);
      if (!list) children.set(id, (list = []));
      list.push(item.id);
    }
  const found = new Set(typeof root === "string" ? [root] : root);
  for (const id of found) for (const child of children.get(id) ?? []) found.add(child);
  return [...found];
}
export function controlLabels(g: GeoSpec) {
  if (
    g.type === "circle" ||
    regularSides(g.type) ||
    g.type === "star" ||
    ["incircle", "circumcircle"].includes(g.type)
  )
    return ["O", "R"];
  if (g.type === "square") return ["A", "C"];
  if (g.type === "rectangle" || g.type === "parallelogram") return ["A", "B", "D"];
  if (g.type === "rhombus") return ["A", "C", "B"];
  if (g.type === "parallel" || g.type === "perpendicular") return ["P"];
  return ["A", "B", "C", "D"];
}

function drawLabel(ctx: CanvasRenderingContext2D, g: ResolvedGeo, background: string) {
  if (!g.label) return;
  const label = measurement(g.label.text, currentLanguage());
  ctx.font = "500 14px Inter, sans-serif";
  ctx.textAlign = "center";
  ctx.lineWidth = 4;
  ctx.strokeStyle = background;
  ctx.strokeText(label, ...g.label.at);
  ctx.fillText(label, ...g.label.at);
}
export function pickCircle(p: XY, all: ItemMap, tolerance: number, interior = false): GeoParent | null {
  for (const item of [...all.values()].reverse()) {
    const g = resolveGeometry(item, all);
    if (
      g?.kind === "circle" &&
      (interior
        ? norm(sub(p, g.vertices[0])) <= g.radius! + tolerance
        : Math.abs(norm(sub(p, g.vertices[0])) - g.radius!) < tolerance)
    )
      return { itemId: item.id };
    if (
      g?.kind === "ellipse" &&
      geometryHit(interior ? { ...item, fill: item.color } : item, p, all, tolerance)
    )
      return { itemId: item.id };
    if (item.kind === "ellipse") {
      const rx = Math.abs(item.w || 0) / 2,
        ry = Math.abs(item.h || 0) / 2,
        c: XY = [item.x + (item.w || 0) / 2, item.y + (item.h || 0) / 2];
      if (
        rx > 0 &&
        ry > 0 &&
        Math.abs(Math.hypot((p[0] - c[0]) / rx, (p[1] - c[1]) / ry) - 1) * Math.min(rx, ry) < tolerance
      )
        return { itemId: item.id };
    }
  }
  return null;
}
export function pickCurve(p: XY, all: ItemMap, tolerance: number): GeoParent | null {
  return pickCircle(p, all, tolerance) || pickEdge(p, all, tolerance);
}
function circleOf(parent: GeoParent, all: ItemMap, seen: Set<string>): { center: XY; radius: number } | null {
  const i = all.get(parent.itemId);
  if (!i) return null;
  const g = resolveGeometry(i, all, seen);
  return g?.kind === "circle" ? { center: g.vertices[0], radius: g.radius! } : null;
}
// Map a rotated ellipse to the unit circle. The segment parameter is
// unchanged by this affine map, including on tangent and reversed segments.
function ellipseCrossings(
  parent: GeoParent,
  e: { a: XY; b: XY; infinite: boolean },
  all: ItemMap,
  seen: Set<string>,
) {
  const item = all.get(parent.itemId);
  if (!item) return [];
  const geo = resolveGeometry(item, all, seen);
  const center: XY =
    geo?.kind === "ellipse" ? geo.vertices[0] : [item.x + (item.w ?? 0) / 2, item.y + (item.h ?? 0) / 2];
  const radii =
    geo?.kind === "ellipse"
      ? geo.radii
      : item.kind === "ellipse"
        ? [Math.abs(item.w ?? 0) / 2, Math.abs(item.h ?? 0) / 2]
        : null;
  if (!radii || radii.some((v) => v < EPS)) return [];
  const r = geo?.rotation ?? 0,
    c = Math.cos(r),
    s = Math.sin(r);
  const local = (p: XY): XY => {
    const [x, y] = sub(p, center);
    return [(x * c + y * s) / radii[0], (y * c - x * s) / radii[1]];
  };
  const a = local(e.a),
    v = sub(local(e.b), a);
  const k = dot(v, v);
  if (k <= Number.EPSILON) return [];
  const t = -dot(a, v) / k;
  const nearest = add(a, mul(v, t));
  const h2 = 1 - dot(nearest, nearest);
  if (h2 < -EPS) return [];
  const dt = Math.sqrt(Math.max(0, h2) / k);
  return (h2 <= EPS ? [t] : [t - dt, t + dt])
    .filter((u) => e.infinite || (u >= -EPS && u <= 1 + EPS))
    .map((u) => add(e.a, mul(sub(e.b, e.a), u)));
}
export function curveIntersections(parents: GeoParent[], all: ItemMap, seen = new Set<string>()): XY[] {
  if (parents.length !== 2) return [];
  const cs = parents.map((p) => (p.edge === undefined ? circleOf(p, all, seen) : null)),
    es = parents.map((p) => (p.edge !== undefined ? resolveEdge(p as EdgeRef, all, seen) : null));
  let points: XY[] = [];
  if (es[0] && !es[1] && !cs[1]) return ellipseCrossings(parents[1], es[0], all, seen);
  if (es[1] && !es[0] && !cs[0]) return ellipseCrossings(parents[0], es[1], all, seen);
  if (es[0] && es[1]) {
    const a = es[0],
      b = es[1],
      u = sub(a.b, a.a),
      v = sub(b.b, b.a),
      den = cross(u, v);
    if (Math.abs(den) < EPS) return [];
    const delta = sub(b.a, a.a),
      t = cross(delta, v) / den,
      q = cross(delta, u) / den;
    if ((a.infinite || (t >= -EPS && t <= 1 + EPS)) && (b.infinite || (q >= -EPS && q <= 1 + EPS)))
      points = [add(a.a, mul(u, t))];
  } else if (cs[0] && cs[1]) {
    const a = cs[0],
      b = cs[1],
      d = norm(sub(b.center, a.center));
    if (d < EPS || d > a.radius + b.radius + EPS || d < Math.abs(a.radius - b.radius) - EPS) return [];
    const t = (a.radius * a.radius - b.radius * b.radius + d * d) / (2 * d),
      height = Math.sqrt(Math.max(0, a.radius * a.radius - t * t)),
      u = unit(sub(b.center, a.center)),
      base = add(a.center, mul(u, t));
    points = height < EPS ? [base] : [add(base, mul(perp(u), height)), sub(base, mul(perp(u), height))];
  } else {
    const c = cs[0] || cs[1],
      e = es[0] || es[1];
    if (!c || !e) return [];
    const u = sub(e.b, e.a),
      d = sub(e.a, c.center),
      A = dot(u, u),
      B = 2 * dot(d, u),
      C = dot(d, d) - c.radius * c.radius,
      disc = B * B - 4 * A * C;
    if (disc < -EPS || A < EPS) return [];
    const q = Math.sqrt(Math.max(0, disc));
    points = [(-B - q) / (2 * A), (-B + q) / (2 * A)]
      .filter((t, i, a) => (!i || Math.abs(t - a[0]) > EPS) && (e.infinite || (t >= -EPS && t <= 1 + EPS)))
      .map((t) => add(e.a, mul(u, t)));
  }
  return points;
}
// A triangle construction stores the selected vertex index, never a snapshot of the triangle.
export function pickTriangle(p: XY, all: ItemMap, tolerance: number): GeoParent | null {
  let best: GeoParent | null = null,
    minimum = Infinity;
  for (const item of [...all.values()].reverse()) {
    if (item.kind !== "geometry") continue;
    const g = resolveGeometry(item, all);
    if (g?.kind !== "polygon" || g.vertices.length !== 3 || !geometryHit(item, p, all, tolerance)) continue;
    g.vertices.forEach((v, edge) => {
      const d = norm(sub(v, p));
      if (d < minimum) {
        minimum = d;
        best = { itemId: item.id, edge };
      }
    });
  }
  return best;
}
function fixed(
  kind: ResolvedGeo["kind"],
  vertices: XY[],
  label?: ResolvedGeo["label"],
  paths?: XY[][],
): ResolvedGeo {
  return { kind, vertices, handles: vertices, editable: vertices.map(() => false), label, paths };
}
function triangleConstruction(
  type: (typeof TRIANGLE_TOOLS)[number],
  parent: GeoParent,
  all: ItemMap,
  seen: Set<string>,
  show: boolean,
): ResolvedGeo | null {
  const item = all.get(parent.itemId),
    g = item && resolveGeometry(item, all, seen),
    index = parent.vertex ?? parent.edge;
  if (g?.kind !== "polygon" || g.vertices.length !== 3 || index === undefined || index > 2) return null;
  const a = g.vertices[index],
    b = g.vertices[(index + 1) % 3],
    c = g.vertices[(index + 2) % 3];
  const ab = sub(b, a),
    ac = sub(c, a),
    bc = sub(c, b),
    area2 = cross(ab, ac);
  const u = norm(ab),
    v = norm(ac),
    w = norm(bc);
  if (Math.abs(area2) < EPS * Math.max(1, u * u, v * v, w * w)) return null;
  const segment = (start: XY, end: XY, marking: MarkSpec) =>
    norm(sub(start, end)) > EPS ? { ...fixed("segment", [start, end]), marking } : null;
  const point = (p: XY, text: string) =>
    fixed("point", [p], show ? { at: add(p, [12, -10]), text } : undefined);
  const circle = (o: XY, r: number): ResolvedGeo => ({
    ...fixed("circle", [o, add(o, [r, 0])]),
    radius: r,
    marking: { kind: "circle", center: o, triangle: type === "incircle" ? [a, b, c] : undefined },
  });
  switch (type) {
    case "median":
      return segment(a, mid(b, c), { kind: "halves", a: b, b: c });
    case "midline":
      return segment(mid(a, b), mid(a, c), { kind: "midline", a, b, c });
    case "altitude":
      return segment(a, add(b, mul(bc, dot(sub(a, b), bc) / (w * w))), {
        kind: "normal",
        anchor: a,
        a: b,
        b: c,
        infinite: false,
      });
    case "triangle-bisector": {
      const end = add(b, mul(bc, u / (u + v)));
      return segment(a, end, { kind: "bisector", origin: a, a: b, b: c, extent: norm(sub(end, a)) });
    }
    case "centroid":
      return point(add(a, mul(add(ab, ac), 1 / 3)), "G");
    case "incircle":
      return circle(add(a, mul(add(mul(ab, v), mul(ac, u)), 1 / (u + v + w))), Math.abs(area2) / (u + v + w));
    default: {
      const ao = mul(sub(mul(perp(ab), v * v), mul(perp(ac), u * u)), 1 / (2 * area2));
      if (type === "orthocenter") return point(add(a, sub(add(ab, ac), mul(ao, 2))), "H");
      return circle(add(a, ao), norm(ao));
    }
  }
}
function resolveAnnotation(item: BoardItem, h: XY[], all: ItemMap, seen: Set<string>): ResolvedGeo | null {
  const g = item.geometry!,
    base = fixed;
  if (isTriangleTool(g.type)) {
    const parent = g.parents?.[0];
    return parent ? triangleConstruction(g.type, parent, all, seen, g.showValue !== false) : null;
  }
  if (g.type === "tangent" || g.type === "chord") {
    const parent = g.parents?.[0],
      circle = parent && circleOf(parent, all, seen);
    if (!circle || circle.radius < EPS) return null;
    // Unit directions are relative to the parent and follow its translation and resize.
    if (g.handles.some((p) => norm(p) < EPS)) return null;
    const rim = (p: XY) => add(circle.center, mul(unit(p), circle.radius));
    const start = rim(g.handles[0]);
    if (g.type === "tangent")
      return {
        ...base("line", [start, add(start, mul(perp(unit(g.handles[0])), 160))]),
        marking: { kind: "tangent", center: circle.center, contact: start },
      };
    const end = rim(g.handles[1]);
    return norm(sub(end, start)) > EPS ? base("segment", [start, end]) : null;
  }
  const parent = g.parents?.[0];
  let a = h[0],
    b = h[1];
  const c = h[2];
  if (parent?.edge !== undefined) {
    const edge = resolveEdge(parent as EdgeRef, all, seen);
    if (!edge || (edge.infinite && ["midpoint", "length", "segment-mark", "perp-bisector"].includes(g.type)))
      return null;
    a = edge.a;
    b = edge.b;
  }
  const label = (at: XY, text: string) => (g.showValue === false ? undefined : { at, text }),
    text = (n: number) => Number(n.toFixed(1)).toLocaleString("ru-RU");
  if (g.type === "center") {
    if (!parent) return null;
    const i = all.get(parent.itemId);
    if (!i) return null;
    const resolved = resolveGeometry(i, all, seen);
    const p =
      resolved && ["circle", "ellipse"].includes(resolved.kind)
        ? resolved.vertices[0]
        : i.kind === "ellipse"
          ? ([i.x + (i.w || 0) / 2, i.y + (i.h || 0) / 2] as XY)
          : null;
    return p ? base("point", [p], label(add(p, [12, 19]), "O")) : null;
  }
  if (g.type === "intersection") {
    const points = curveIntersections(g.parents || [], all, seen),
      p = points[g.branch || 0];
    return p ? base("point", [p], label(add(p, [12, -10]), g.branch ? "I₂" : "I₁")) : null;
  }
  if (g.type === "radius" || g.type === "diameter") {
    if (!parent) return null;
    const circle = circleOf(parent, all, seen);
    if (!circle) return null;
    const u = unit(g.relativeDirection ? g.handles[0] : sub(a, circle.center)),
      end = add(circle.center, mul(u, circle.radius)),
      start = g.type === "diameter" ? sub(circle.center, mul(u, circle.radius)) : circle.center;
    return {
      ...base(
        "segment",
        [start, end],
        label(
          add(mid(start, end), mul(perp(u), -16)),
          (g.type === "radius" ? "r = " : "d = ") + text(norm(sub(end, start)) / 24) + " ед.",
        ),
      ),
      marking:
        g.type === "diameter"
          ? { kind: "halves", a: start, b: end, center: true }
          : { kind: "circle", center: circle.center },
    };
  }
  if (g.type === "angle" || g.type === "angle-bisector") {
    const u = unit(sub(a, b)),
      v = unit(sub(c, b));
    if (norm(sub(a, b)) < EPS || norm(sub(c, b)) < EPS) return null;
    const radians = Math.acos(Math.max(-1, Math.min(1, dot(u, v)))),
      degrees = (radians * 180) / Math.PI;
    if (radians < EPS || Math.abs(Math.PI - radians) < EPS) return null;
    const bis = unit(add(u, v));
    if (g.type === "angle-bisector")
      return {
        ...base("line", [b, add(b, mul(bis, 160))]),
        marking: { kind: "bisector", origin: b, a, b: c, extent: 160, guide: true },
      };
    const r = Math.min(28, norm(sub(a, b)) * 0.3, norm(sub(c, b)) * 0.3),
      paths: XY[][] = [];
    if (Math.abs(radians - Math.PI / 2) < EPS) {
      const k = r * 0.75;
      paths.push([add(b, mul(u, k)), add(b, add(mul(u, k), mul(v, k))), add(b, mul(v, k))]);
    } else {
      const start = Math.atan2(u[1], u[0]),
        sign = Math.sign(cross(u, v));
      for (let n = 0; n < (g.marks || 1); n++) {
        const radius = r + n * 5;
        paths.push(
          Array.from({ length: 25 }, (_, i) =>
            add(b, [
              Math.cos(start + (sign * radians * i) / 24) * radius,
              Math.sin(start + (sign * radians * i) / 24) * radius,
            ]),
          ),
        );
      }
    }
    return base(
      "angle",
      [a, b, c],
      label(add(b, mul(bis, r + 19 + (g.marks || 1) * 3)), text(degrees) + "°"),
      paths,
    );
  }
  if (!b || norm(sub(b, a)) < EPS) return null;
  const m = mid(a, b),
    u = unit(sub(b, a)),
    n = perp(u);
  if (g.type === "midpoint")
    return {
      ...base("point", [m], label(add(m, [12, 19]), "M")),
      marking: { kind: "halves", a, b, guide: !parent },
    };
  if (g.type === "perp-bisector")
    return {
      ...base("line", [m, add(m, mul(n, 160))]),
      marking: { kind: "halves", a, b, guide: !parent, perpendicular: true },
    };
  if (g.type === "length")
    return base("mark", [a, b], label(add(m, mul(n, -18)), text(norm(sub(b, a)) / 24) + " ед."), [
      [add(a, mul(n, -5)), add(a, mul(n, 5))],
      [add(b, mul(n, -5)), add(b, mul(n, 5))],
      [add(a, mul(n, -9)), add(b, mul(n, -9))],
    ]);
  if (g.type === "segment-mark") {
    const paths = Array.from({ length: g.marks || 1 }, (_, i) => {
      const p = add(m, mul(u, (i - ((g.marks || 1) - 1) / 2) * 6));
      return [add(p, mul(n, -6)), add(p, mul(n, 6))];
    });
    return base("mark", [a, b], undefined, paths);
  }
  return null;
}
