import { useState, type RefObject } from "react";
import { BLUE, type BoardItem } from "@/lib/board";
import type { Tool } from "./use-board";
import {
  isTriangleTool,
  pickTriangle,
  pickCircle,
  pickCurve,
  curveIntersections,
  resolveGeometry,
  makeGeometry,
  pickEdge,
  pickAnchor,
  validGeometry,
  resolveEdge,
  sub,
  norm,
  type GeoType,
  type XY,
  type EdgeRef,
  type GeoParent,
} from "@/lib/geometry";

type Options = {
  itemsRef: RefObject<Map<string, BoardItem>>;
  zoomLevel: number;
  constructionHints: boolean;
  active: RefObject<BoardItem | null>;
  liveDirty: RefObject<boolean>;
  isDragging: () => boolean;
  save: (item: BoardItem) => void;
  replaceAtomically: (items: BoardItem[], removed: string[], record: boolean) => void;
  notify: (message: string) => void;
  setSelected: (id: string | null) => void;
  setTool: (tool: Tool) => void;
};
export function useConstruction({
  itemsRef,
  zoomLevel,
  constructionHints,
  active: activeRef,
  liveDirty: liveDirtyRef,
  isDragging,
  save,
  replaceAtomically,
  notify,
  setSelected,
  setTool,
}: Options) {
  const [geoTool, setGeoToolState] = useState<GeoType>("circle"),
    [geoColor, setGeoColor] = useState(BLUE),
    [geoWidth, setGeoWidth] = useState(2),
    [geoSource, setGeoSource] = useState<EdgeRef | null>(null),
    [triangleError, setTriangleError] = useState(""),
    [geoDraft, setGeoDraft] = useState<XY[]>([]);
  const [geoMarks, setGeoMarks] = useState(1),
    [geoParents, setGeoParents] = useState<GeoParent[]>([]);
  function undoConstruction() {
    setGeoParents([]);
    setTriangleError("");
    setGeoDraft((d) => d.slice(0, -1));
    setGeoSource(null);
    activeRef.current = null;
    liveDirtyRef.current = true;
  }
  function resetConstruction() {
    setTriangleError("");
    setGeoParents([]);
    setGeoDraft([]);
    setGeoSource(null);
    if (!isDragging()) {
      activeRef.current = null;
      liveDirtyRef.current = true;
    }
  }
  function chooseGeometry(type: GeoType) {
    resetConstruction();
    setGeoToolState(type);
    setTool("geometry");
    setSelected(null);
  }
  function geometryItem(type: GeoType, a: XY, b: XY) {
    const first = ["line", "segment"].includes(type) ? pickAnchor(a, itemsRef.current, 10 / zoomLevel) : null,
      second = ["line", "segment"].includes(type) ? pickAnchor(b, itemsRef.current, 10 / zoomLevel) : null;
    const item = {
      ...makeGeometry(type, first?.point || a, second?.point || b),
      color: geoColor,
      size: geoWidth,
    };
    if (first || second) item.geometry!.ends = [first?.ref || null, second?.ref || null];
    return item;
  }
  function commitGeometry(item: BoardItem) {
    if (!validGeometry(item, itemsRef.current)) {
      if (item.geometry?.type === "triangle" && geoDraft.length === 2)
        setTriangleError("Поставьте третью вершину в стороне от линии AB.");
      else notify("Увеличьте размер фигуры или выберите другую точку");
      return false;
    }
    save(item);
    setSelected(item.id);
    resetConstruction();
    setTool("select");
    return true;
  }
  function placeTriangleVertex(p: XY) {
    const zoom = zoomLevel;
    const snapped = pickAnchor(p, itemsRef.current, 8 / zoom)?.point || p;
    if (geoDraft.some((vertex) => norm(sub(vertex, snapped)) < 3 / zoom)) {
      setTriangleError("Здесь уже есть вершина. Выберите другую точку.");
      return;
    }
    setTriangleError("");
    if (geoDraft.length < 2) {
      setGeoDraft([...geoDraft, snapped]);
      liveDirtyRef.current = true;
      return;
    }
    const item = geometryItem("triangle", geoDraft[0], snapped);
    item.geometry!.handles = [...geoDraft, snapped].map((v) => sub(v, geoDraft[0]));
    commitGeometry(item);
  }
  function geometryDown(p: XY) {
    const all = itemsRef.current,
      tolerance = 12 / zoomLevel;
    function derived(type: GeoType, points: XY[], parents?: GeoParent[]) {
      const item = { ...geometryItem(type, points[0], points.at(-1)!), x: 0, y: 0 };
      item.geometry = {
        type,
        handles: points,
        parents,
        marks: geoMarks,
        showValue: true,
        refs: parents ? undefined : points.map((p) => pickAnchor(p, all, tolerance)?.ref || null),
      };
      return item;
    }
    if (isTriangleTool(geoTool)) {
      const triangle = pickTriangle(p, all, tolerance);
      if (!triangle) {
        if (constructionHints) notify("Нажмите на вершину или внутри треугольника");
        return true;
      }
      const item = derived(geoTool, [[0, 0]], [{ ...triangle, vertex: triangle.edge }]);
      commitGeometry(item);
      return true;
    }
    if (geoTool === "chord" || geoTool === "tangent") {
      const parent = geoParents[0] || pickCircle(p, all, tolerance);
      const target = parent && all.get(parent.itemId),
        circle = target && resolveGeometry(target, all);
      if (!parent || circle?.kind !== "circle") {
        resetConstruction();
        if (constructionHints) notify("Нажмите на контур окружности");
        return true;
      }
      const offset = sub(p, circle.vertices[0]);
      if (norm(offset) < 1e-6 || Math.abs(norm(offset) - circle.radius!) > tolerance) {
        if (constructionHints) notify("Укажите точку на окружности");
        return true;
      }
      if (geoTool === "chord" && !geoDraft.length) {
        setGeoParents([parent]);
        setGeoDraft([p]);
        liveDirtyRef.current = true;
        return true;
      }
      const directions = geoTool === "chord" ? [sub(geoDraft[0], circle.vertices[0]), offset] : [offset];
      const item = derived(geoTool, directions, [parent]);
      if (!validGeometry(item, all)) {
        if (constructionHints) notify("Укажите две разные точки окружности");
        return true;
      }
      commitGeometry(item);
      return true;
    }
    if (geoTool === "polygon") {
      const close = geoDraft.length >= 3 && norm(sub(p, geoDraft[0])) <= tolerance;
      const point = pickAnchor(p, all, tolerance)?.point || p;
      if (!close && geoDraft.some((v) => norm(sub(v, point)) < tolerance / 3)) {
        if (constructionHints) notify("Добавьте другую вершину или замкните контур в первой точке");
        return true;
      }
      const next = close ? geoDraft : [...geoDraft, point];
      if (close || next.length === 12) {
        const item = geometryItem("polygon", next[0], next[1]);
        item.geometry!.handles = next.map((v) => sub(v, next[0]));
        commitGeometry(item);
      } else setGeoDraft(next);
      liveDirtyRef.current = true;
      return true;
    }
    if (geoTool === "center") {
      const circle = pickCircle(p, all, tolerance, true);
      if (!circle) {
        if (constructionHints) notify("Выберите окружность или эллипс");
        return true;
      }
      commitGeometry(derived(geoTool, [p], [circle]));
      return true;
    }
    if (geoTool === "radius" || geoTool === "diameter") {
      if (!geoParents.length) {
        const circle = pickCircle(p, all, tolerance, true);
        if (!circle) {
          if (constructionHints) notify("Выберите окружность");
          return true;
        }
        const target = all.get(circle.itemId),
          g = target && resolveGeometry(target, all);
        if (g?.kind !== "circle") {
          if (constructionHints) notify("Радиус и диаметр строятся для окружности");
          return true;
        }
        setGeoParents([circle]);
        return true;
      }
      const target = all.get(geoParents[0].itemId);
      const circle = target && resolveGeometry(target, all);
      if (circle?.kind !== "circle") {
        resetConstruction();
        return true;
      }
      const vector = sub(p, circle.vertices[0]),
        length = norm(vector);
      if (length < 1e-6) {
        if (constructionHints) notify("Выберите направление от центра окружности");
        return true;
      }
      const item = derived(geoTool, [[vector[0] / length, vector[1] / length]], geoParents);
      item.geometry!.relativeDirection = true;
      commitGeometry(item);
      return true;
    }
    if (geoTool === "intersection") {
      const curve = pickCurve(p, all, tolerance);
      if (!curve) {
        if (constructionHints) notify("Выберите линию, сторону фигуры, эллипс или окружность");
        return true;
      }
      if (!geoParents.length) {
        setGeoParents([curve]);
        return true;
      }
      const parents = [geoParents[0], curve];
      if (parents[0].itemId === curve.itemId && parents[0].edge === curve.edge) {
        if (constructionHints) notify("Выберите другой объект");
        return true;
      }
      const points = curveIntersections(parents, all);
      if (!points.length) {
        if (constructionHints) notify("У выбранных объектов нет точек пересечения");
        return true;
      }
      const items = points.map((point, branch) => {
        const item = derived("intersection", [point], parents);
        item.geometry!.branch = branch;
        delete item.geometry!.refs;
        return item;
      });
      replaceAtomically(items, [], true);
      setSelected(items[0].id);
      resetConstruction();
      setTool("select");
      return true;
    }
    if (["midpoint", "perp-bisector", "length", "segment-mark"].includes(geoTool)) {
      if (!geoDraft.length) {
        const edge = pickEdge(p, all, tolerance),
          resolved = edge && resolveEdge(edge, all);
        if (edge && resolved && !resolved.infinite) {
          commitGeometry(derived(geoTool, [resolved.a, resolved.b], [edge]));
          return true;
        }
        if (geoTool === "segment-mark") {
          if (constructionHints) notify("Нажмите на отрезок или сторону фигуры");
          return true;
        }
      }
      const point = pickAnchor(p, all, tolerance)?.point || p,
        next = [...geoDraft, point];
      if (next.length === 2) commitGeometry(derived(geoTool, next));
      else setGeoDraft(next);
      return true;
    }
    if (geoTool === "angle" || geoTool === "angle-bisector") {
      const point = pickAnchor(p, all, tolerance)?.point || p,
        next = [...geoDraft, point];
      if (next.length === 3) commitGeometry(derived(geoTool, next));
      else setGeoDraft(next);
      liveDirtyRef.current = true;
      return true;
    }

    if (geoTool === "point") {
      commitGeometry(geometryItem("point", p, p));
      return true;
    }
    if (geoTool === "parallel" || geoTool === "perpendicular") {
      if (!geoSource) {
        const edge = pickEdge(p, itemsRef.current, 12 / zoomLevel);
        if (!edge) {
          if (constructionHints) notify("Выберите прямую, отрезок или сторону фигуры");
          return true;
        }
        setGeoSource(edge);
        setSelected(null);
        liveDirtyRef.current = true;
        return true;
      }
      if (!resolveEdge(geoSource, itemsRef.current)) {
        setGeoSource(null);
        notify("Исходная линия удалена. Выберите другую.");
        return true;
      }
      const anchor = pickAnchor(p, itemsRef.current, 12 / zoomLevel),
        at = anchor?.point || p,
        item = geometryItem(geoTool, at, at);
      item.geometry!.source = geoSource;
      if (anchor) item.geometry!.through = anchor.ref;
      commitGeometry(item);
      return true;
    }
    if (geoDraft.length) {
      const item = geometryItem(geoTool, geoDraft[0], p);
      commitGeometry(item);
      return true;
    }
    return false;
  }
  return {
    geoTool,
    geoColor,
    setGeoColor,
    geoWidth,
    setGeoWidth,
    geoSource,
    triangleError,
    geoDraft,
    setGeoDraft,
    geoMarks,
    setGeoMarks,
    geoParents,
    undoConstruction,
    resetConstruction,
    chooseGeometry,
    geometryItem,
    commitGeometry,
    placeTriangleVertex,
    geometryDown,
  };
}
