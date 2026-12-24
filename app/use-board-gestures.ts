import { useEffect, useRef, type RefObject } from "react";
import { appendStrokePoint, type BoardItem, type Point } from "@/lib/board";
import type { Change } from "@/lib/board-document";
import { hit } from "@/lib/board-hit";
import {
  ANNOTATION_TYPES,
  geometryPositionDependencies,
  resolveGeometry,
  moveGeometryHandle,
  pickAnchor,
  validGeometry,
  type XY,
} from "@/lib/geometry";
import { completeStroke, simplifyPoints } from "@/lib/stroke-codec";
import type { ShapeRecognitionQueue } from "@/lib/shape-recognition";
import type { RealtimeInk } from "@/lib/realtime";
import { resizeTextBox } from "@/lib/note-layout";
import { imageCorners, resizeImage } from "@/lib/image-geometry";
import { bindContactInput, isPenEraser, type BoardPointer, type ContactHandlers } from "@/lib/contact-input";
import { planFill } from "@/lib/region-fill";
import {
  bounds,
  selectionRect,
  selectionBounds,
  enclosedIds,
  contains,
  canMoveSelection,
  translateSelection,
} from "@/lib/selection";
import { eraserHits } from "@/lib/eraser";
import type { Tool } from "./use-board";
import type { useBoardCamera, View } from "./use-board-camera";
import type { useBoardHistory } from "./use-board-history";
import type { useConstruction } from "./use-construction";
import { useLatest } from "./use-latest";

export type Drag = {
  preview?: BoardItem[];
  delta?: XY;
  erased?: Change[];
  erasePoint?: XY;
  beforeGroup?: BoardItem[];
  selectionBefore?: string[];
  end?: Point;
  type:
    | "marquee"
    | "group-move"
    | "pan"
    | "draw"
    | "fill"
    | "shape"
    | "move"
    | "erase"
    | "geo-handle"
    | "geo-click"
    | "text-resize"
    | "image-resize";
  handle?: number;
  start: Point;
  screen: [number, number];
  view: View;
  before?: BoardItem;
  item?: BoardItem;
  pointer: number;
  pointerType: string;
  last: [number, number];
  raw: [number, number];
};
const uid = () => crypto.randomUUID();

type Options = {
  surfaceRef: RefObject<HTMLDivElement | null>;
  camera: ReturnType<typeof useBoardCamera>;
  commands: ReturnType<typeof useBoardHistory>;
  construction: ReturnType<typeof useConstruction>;
  drag: RefObject<Drag | null>;
  active: RefObject<BoardItem | null>;
  position: RefObject<Point | null>;
  space: RefObject<boolean>;
  liveDirty: RefObject<boolean>;
  projectionPending: RefObject<boolean>;
  itemsRef: RefObject<Map<string, BoardItem>>;
  buffer: RefObject<{ visible: Map<string, BoardItem> }>;
  bridge: RefObject<RealtimeInk | null>;
  cursor: RefObject<number>;
  generation: RefObject<number | null>;
  shapes: RefObject<ShapeRecognitionQueue | null>;
  enabled: boolean;
  tool: Tool;
  setTool: (tool: Tool) => void;
  color: string;
  size: number;
  fillColor: string;
  fillOpacity: number;
  calligraphy: boolean;
  selectedIds: string[];
  selectedItems: () => BoardItem[];
  setSelected: (id: string | null) => void;
  setSelectedIds: (ids: string[]) => void;
  restoreDrag: () => void;
  openTextEditor: (item: BoardItem, isNew?: boolean) => void;
  removeMany: (ids: string[], record: boolean) => Change[];
  notify: (message: string) => void;
};

export function useBoardGestures({
  surfaceRef,
  camera,
  commands,
  construction,
  drag: dragRef,
  active: activeRef,
  position: positionRef,
  space,
  liveDirty: liveDirtyRef,
  projectionPending: projectionPendingRef,
  itemsRef,
  buffer,
  bridge,
  cursor,
  generation,
  shapes,
  enabled,
  tool,
  setTool,
  color,
  size,
  fillColor,
  fillOpacity,
  calligraphy,
  selectedIds,
  selectedItems,
  setSelected,
  setSelectedIds,
  restoreDrag,
  openTextEditor,
  removeMany,
  notify,
}: Options) {
  const { view, world, dimensions, setView } = camera;
  const { save, replaceAtomically, commitGroup } = commands;
  const {
    geoTool,
    geoDraft,
    geoSource,
    setGeoDraft,
    geometryDown,
    placeTriangleVertex,
    commitGeometry,
    geometryItem,
  } = construction;
  const selected = selectedIds.length === 1 ? selectedIds[0] : null;
  const touches = useRef(new Map<number, [number, number]>()),
    pinch = useRef<{ distance: number; view: View; world: [number, number] } | null>(null);

  function fillAt(p: Point) {
    const viewport = {
      x: -view.x / view.z,
      y: -view.y / view.z,
      w: dimensions.w / view.z,
      h: dimensions.h / view.z,
    };
    const plan = planFill(buffer.current.visible, [p[0], p[1]], viewport, view.z, fillColor, fillOpacity);
    if (!plan) {
      notify("Нажмите внутри замкнутой области. Для штрихов весь контур должен быть виден на экране.");
      return;
    }
    const { upserts, removeIds } = plan;
    if (upserts.length === 1 && !removeIds.length) {
      save(upserts[0], itemsRef.current.get(upserts[0].id) ?? null);
    } else {
      replaceAtomically(upserts, removeIds, true);
    }
    setSelected(null);
  }
  function eraseAlong(d: Drag, p: XY) {
    const ids = eraserHits(buffer.current.visible, d.erasePoint || p, p, 8 / view.z);
    d.erasePoint = p;
    if (ids.length) d.erased!.push(...removeMany(ids, false));
  }
  function pointerDown(e: BoardPointer) {
    const penEraser = isPenEraser(e);
    if (!enabled || (e.button > 1 && !penEraser)) return;
    if (e.cancelable) e.preventDefault();
    if (e.pointerType === "touch") {
      touches.current.set(e.pointerId, [e.clientX, e.clientY]);
      if (touches.current.size === 2) {
        const [a, b] = [...touches.current.values()],
          cx = (a[0] + b[0]) / 2,
          cy = (a[1] + b[1]) / 2;
        restoreDrag();
        pinch.current = {
          distance: Math.hypot(a[0] - b[0], a[1] - b[1]),
          view: { ...view },
          world: [(cx - view.x) / view.z, (cy - view.y) / view.z],
        };
        dragRef.current = null;
        activeRef.current = null;
        liveDirtyRef.current = true;
        return;
      }
    }
    if (dragRef.current) return;
    const p = world(e);
    positionRef.current = p;
    const effective = space.current || e.button === 1 ? "hand" : penEraser ? "eraser" : tool,
      common = {
        start: p,
        screen: [e.clientX, e.clientY] as [number, number],
        view: { ...view },
        pointer: e.pointerId,
        pointerType: e.pointerType,
        last: [e.clientX, e.clientY] as [number, number],
        raw: [e.clientX, e.clientY] as [number, number],
      };
    if (effective !== "pen") shapes.current?.cancel();
    if (effective === "hand") {
      dragRef.current = { ...common, type: "pan" };
      return;
    }
    if (effective === "select" && selectedIds.length > 1) {
      const group = selectedItems(),
        box = selectionBounds(group, itemsRef.current);
      if (box && contains(box, [p[0], p[1]], 6 / view.z)) {
        if (!canMoveSelection(group)) {
          notify("Добавьте в выделение опорные точки связанных фигур");
          return;
        }
        dragRef.current = { ...common, type: "group-move", beforeGroup: group.map((i) => ({ ...i })) };
        return;
      }
    }
    if (effective === "select" && selected) {
      const chosen = itemsRef.current.get(selected);
      if (chosen && (chosen.kind === "note" || (chosen.kind === "text" && !chosen.printed))) {
        const box = bounds(chosen);
        const side = [box.x - 6 / view.z, box.x + box.w + 6 / view.z].findIndex(
          (x) => Math.abs(p[0] - x) <= 11 / view.z && Math.abs(p[1] - box.y - box.h / 2) <= 15 / view.z,
        );
        if (side >= 0) {
          dragRef.current = { ...common, type: "text-resize", before: chosen, item: chosen, handle: side };
          return;
        }
      }
      if (chosen?.kind === "image") {
        const index = imageCorners(chosen).findIndex(
          (h) => Math.hypot(h[0] - p[0], h[1] - p[1]) < 13 / view.z,
        );
        if (index >= 0) {
          dragRef.current = {
            ...common,
            type: "image-resize",
            handle: index,
            before: structuredClone(chosen),
            item: chosen,
          };
          return;
        }
      }
    }
    if ((effective === "select" || effective === "geometry") && selected) {
      const chosen = itemsRef.current.get(selected),
        resolved = chosen?.kind === "geometry" ? resolveGeometry(chosen, itemsRef.current) : null;
      if (chosen && resolved) {
        const index = resolved.handles.findIndex(
          (h, n) => resolved.editable[n] && Math.hypot(h[0] - p[0], h[1] - p[1]) < 11 / view.z,
        );
        if (index >= 0) {
          dragRef.current = {
            ...common,
            type: "geo-handle",
            handle: index,
            before: structuredClone(chosen),
            item: chosen,
          };
          return;
        }
      }
    }
    if (effective === "geometry") {
      const point: XY = [p[0], p[1]];
      if (
        (geoTool === "triangle" && geoDraft.length > 0) ||
        ["point", "polygon", "parallel", "perpendicular", ...ANNOTATION_TYPES].includes(geoTool)
      ) {
        dragRef.current = { ...common, type: "geo-click" };
        return;
      }
      // The first triangle gesture is a drag until release distinguishes it from a tap.
      if (geoTool !== "triangle" && geometryDown(point)) return;
      setSelected(null);
      const item = geometryItem(geoTool, point, point);
      activeRef.current = item;
      dragRef.current = { ...common, type: "shape", item };
      liveDirtyRef.current = true;
      return;
    }
    if (effective === "pen" || effective === "marker") {
      if (effective === "pen") shapes.current?.pause();
      setSelected(null);
      const i: BoardItem = {
        id: uid(),
        kind: "stroke",
        x: 0,
        y: 0,
        color,
        size,
        pressure: false,
        brush: effective === "marker" ? "highlighter" : "pen",
        ...(effective === "pen" && calligraphy ? { calligraphy: true } : {}),
        smoothing: 5 / view.z,
        points: [p],
      };
      activeRef.current = i;
      dragRef.current = { ...common, type: "draw", item: i };
      liveDirtyRef.current = true;
      return;
    }
    if (effective === "fill") {
      dragRef.current = { ...common, type: "fill" };
      return;
    }
    if (effective === "eraser") {
      const d: Drag = { ...common, type: "erase", erased: [], erasePoint: [p[0], p[1]] };
      dragRef.current = d;
      eraseAlong(d, [p[0], p[1]]);
      return;
    }
    if (effective === "select") {
      const i = hit([...buffer.current.visible.values()], p, view.z);
      setSelected(i?.id || null);
      if (i) {
        const resolved = i.kind === "geometry" ? resolveGeometry(i, itemsRef.current) : null,
          index =
            resolved?.handles.findIndex(
              (h, n) => resolved.editable[n] && Math.hypot(h[0] - p[0], h[1] - p[1]) < 11 / view.z,
            ) ?? -1;
        if (index >= 0) {
          dragRef.current = {
            ...common,
            type: "geo-handle",
            handle: index,
            before: structuredClone(i),
            item: i,
          };
          return;
        }
        if (geometryPositionDependencies(i.geometry).length) {
          notify("Перемещайте опорную точку или исходную фигуру");
          return;
        }
        dragRef.current = { ...common, type: "move", before: { ...i }, item: i };
      } else {
        dragRef.current = { ...common, type: "marquee", end: p, selectionBefore: [...selectedIds] };
        liveDirtyRef.current = true;
      }
      return;
    }
    if (effective === "note" || effective === "text") {
      openTextEditor(
        {
          id: uid(),
          kind: effective,
          x: p[0],
          y: p[1],
          w: Math.min(effective === "note" ? 215 : 320, Math.max(120, (dimensions.w - 92) / view.z)),
          align: "left",
          h: effective === "note" ? 192 : undefined,
          color: effective === "note" ? "#fff6d9" : color,
          size: effective === "note" ? 17 : 24,
          text: "",
        },
        true,
      );
      return;
    }
    const i: BoardItem = { id: uid(), kind: effective, x: p[0], y: p[1], w: 0, h: 0, color, size };
    activeRef.current = i;
    dragRef.current = { ...common, type: "shape", item: i };
    liveDirtyRef.current = true;
  }
  function pointerMove(e: BoardPointer) {
    positionRef.current = world(e);
    if (tool === "geometry") {
      liveDirtyRef.current = true;
      if (!dragRef.current && geoSource && (geoTool === "parallel" || geoTool === "perpendicular")) {
        const anchor = pickAnchor(
            [positionRef.current[0], positionRef.current[1]],
            itemsRef.current,
            12 / view.z,
          ),
          at = anchor?.point || ([positionRef.current[0], positionRef.current[1]] as XY);
        const item = geometryItem(geoTool, at, at);
        item.geometry!.source = geoSource;
        if (anchor) item.geometry!.through = anchor.ref;
        activeRef.current = item;
      } else if (
        !dragRef.current &&
        geoDraft.length &&
        geoTool !== "triangle" &&
        geoTool !== "polygon" &&
        !ANNOTATION_TYPES.includes(geoTool)
      )
        activeRef.current = geometryItem(geoTool, geoDraft[0], [
          positionRef.current[0],
          positionRef.current[1],
        ]);
    }
    if (e.pointerType === "touch" && touches.current.has(e.pointerId)) {
      touches.current.set(e.pointerId, [e.clientX, e.clientY]);
      if (pinch.current && touches.current.size >= 2) {
        const [a, b] = [...touches.current.values()],
          p = pinch.current,
          z = Math.max(
            0.15,
            Math.min(3, (p.view.z * Math.hypot(a[0] - b[0], a[1] - b[1])) / Math.max(1, p.distance)),
          );
        setView({ x: (a[0] + b[0]) / 2 - p.world[0] * z, y: (a[1] + b[1]) / 2 - p.world[1] * z, z });
        return;
      }
    }
    const d = dragRef.current;
    if (!d || d.pointer !== e.pointerId) return;
    d.last = [e.clientX, e.clientY];
    if (e.cancelable) e.preventDefault();
    if (d.type === "pan") {
      setView({ ...d.view, x: d.view.x + e.clientX - d.screen[0], y: d.view.y + e.clientY - d.screen[1] });
      return;
    }
    const p = world(e);
    if (d.type === "move" || d.type === "group-move") {
      const ids = d.beforeGroup?.map((i) => i.id) ?? (d.before ? [d.before.id] : []);
      if (ids.length)
        bridge.current?.drag(
          ids,
          p[0] - d.start[0],
          p[1] - d.start[1],
          cursor.current,
          generation.current ?? -1,
        );
    }
    if (d.type === "marquee") {
      d.end = p;
      liveDirtyRef.current = true;
    } else if (d.type === "group-move" && d.beforeGroup) {
      d.delta = [p[0] - d.start[0], p[1] - d.start[1]];
      projectionPendingRef.current = true;
    } else if (d.type === "draw" && d.item) {
      const events = e.getCoalescedEvents?.() || [];
      for (const ev of [...events, e]) {
        if (ev.clientX === d.raw[0] && ev.clientY === d.raw[1]) continue;
        appendStrokePoint(d.item.points!, world(ev), d.view.z);
        d.raw = [ev.clientX, ev.clientY];
      }
      if (d.item.points!.length > 32768) {
        d.item.points = simplifyPoints(d.item.points!, 0.2 / d.view.z, 8192);
      }
      liveDirtyRef.current = true;
    } else if (d.type === "shape" && d.item) {
      if (d.item.kind === "geometry") {
        const next = geometryItem(geoTool, [d.start[0], d.start[1]], [p[0], p[1]]);
        next.id = d.item.id;
        d.item = next;
        activeRef.current = next;
      } else {
        d.item.w = p[0] - d.start[0];
        d.item.h = p[1] - d.start[1];
      }
      liveDirtyRef.current = true;
    } else if ((d.type === "image-resize" || d.type === "text-resize") && d.before) {
      const next =
        d.type === "image-resize"
          ? resizeImage(d.before, d.handle!, [p[0], p[1]])
          : resizeTextBox(d.before, d.handle === 0, p[0] - d.start[0]);
      d.item = next;
      d.preview = [next];
      projectionPendingRef.current = true;
    } else if (d.type === "geo-handle" && d.before) {
      const next = moveGeometryHandle(d.before, d.handle!, [p[0], p[1]]);
      if (validGeometry(next, itemsRef.current)) {
        d.item = next;
        d.preview = [next];
        projectionPendingRef.current = true;
      }
    } else if (d.type === "move" && d.item && d.before) {
      const i = { ...d.before, x: d.before.x + p[0] - d.start[0], y: d.before.y + p[1] - d.start[1] };
      d.item = i;
      d.preview = [i];
      projectionPendingRef.current = true;
    } else if (d.type === "erase") eraseAlong(d, [p[0], p[1]]);
  }
  function pointerUp(e: BoardPointer, cancel = false) {
    touches.current.delete(e.pointerId);
    if (touches.current.size < 2) pinch.current = null;
    const d = dragRef.current;
    if (!d || d.pointer !== e.pointerId) return;
    if (cancel && d.pointerType === "pen" && d.type === "draw") {
      e = { ...e, clientX: d.last[0], clientY: d.last[1] };
      cancel = false;
    }
    if (d.type === "marquee" && !cancel) {
      const p = world(e),
        distance = Math.hypot(e.clientX - d.screen[0], e.clientY - d.screen[1]),
        ids =
          distance > 4
            ? enclosedIds(buffer.current.visible, selectionRect([d.start[0], d.start[1]], [p[0], p[1]]))
            : (() => {
                const item = hit([...buffer.current.visible.values()], p, view.z);
                return item ? [item.id] : [];
              })();
      setSelectedIds(ids);
      if (ids.length) setTool("select");
    }
    d.preview = undefined;
    d.delta = undefined;
    const moved = Math.hypot(e.clientX - d.screen[0], e.clientY - d.screen[1]) > 2;
    if ((d.type === "move" || d.type === "group-move") && (cancel || !moved))
      bridge.current?.drag([], 0, 0, cursor.current, generation.current ?? -1);
    if (d.type === "move" && d.before && !cancel && moved) {
      const end = world(e),
        dx = end[0] - d.start[0],
        dy = end[1] - d.start[1];
      const after = { ...d.before, x: d.before.x + dx, y: d.before.y + dy };
      commitGroup([{ before: d.before, after }], true, [dx, dy]);
    }
    if (d.type === "group-move" && !cancel && d.beforeGroup) {
      if (moved) {
        const p = world(e),
          dx = p[0] - d.start[0],
          dy = p[1] - d.start[1],
          original = d.beforeGroup;
        const changes = translateSelection(original, dx, dy).map((after, n) => ({
          before: original[n],
          after,
        }));
        commitGroup(changes, true, [dx, dy]);
      } else restoreDrag();
    }
    if (d.type === "erase" && !cancel) {
      const p = world(e);
      eraseAlong(d, [p[0], p[1]]);
      commitGroup(d.erased || [], true);
    }
    if (d.type === "geo-click" && !cancel) {
      const end = world(e);
      if (geoTool === "triangle") placeTriangleVertex([end[0], end[1]]);
      else geometryDown([end[0], end[1]]);
    }
    if (d.type === "fill" && !cancel && Math.hypot(e.clientX - d.screen[0], e.clientY - d.screen[1]) < 6)
      fillAt(world(e));
    if (d.item && !cancel) {
      if (d.type === "draw") {
        appendStrokePoint(d.item.points!, world(e), d.view.z, true);
        const saved = save(completeStroke(d.item, 0.15 / d.view.z));
        if (saved) shapes.current?.add(saved, d.view.z);
      }
      if (d.type === "shape" && d.item.kind === "geometry") {
        if (Math.hypot(e.clientX - d.screen[0], e.clientY - d.screen[1]) > 4) {
          const end = world(e),
            item = geometryItem(geoTool, [d.start[0], d.start[1]], [end[0], end[1]]);
          item.id = d.item.id;
          commitGeometry(item);
        } else if (geoTool === "triangle") {
          const end = world(e);
          placeTriangleVertex([end[0], end[1]]);
        } else setGeoDraft([[d.start[0], d.start[1]]]);
      }
      if (
        d.type === "shape" &&
        d.item.kind !== "geometry" &&
        (Math.abs(d.item.w || 0) > 5 || Math.abs(d.item.h || 0) > 5)
      ) {
        save({ ...d.item });
        setSelected(d.item.id);
        setTool("select");
      }
      if (
        (d.type === "geo-handle" || d.type === "image-resize" || d.type === "text-resize") &&
        d.before &&
        moved
      )
        save(d.item, d.before);
    }
    if (cancel) {
      restoreDrag();
      shapes.current?.resume();
    } else if (d.before && !moved) restoreDrag();
    activeRef.current = null;
    dragRef.current = null;
    liveDirtyRef.current = true;
  }
  function interruptInput() {
    const d = dragRef.current;
    if (d)
      pointerUp(
        {
          pointerId: d.pointer,
          pointerType: d.pointerType,
          clientX: d.last[0],
          clientY: d.last[1],
          button: 0,
          buttons: 0,
          timeStamp: performance.now(),
          cancelable: false,
          preventDefault() {},
        },
        true,
      );
    touches.current.clear();
    pinch.current = null;
    activeRef.current = null;
    dragRef.current = null;
    liveDirtyRef.current = true;
  }
  const inputHandlers = useLatest<ContactHandlers>({
    down: pointerDown,
    move: pointerMove,
    up: pointerUp,
    active: () =>
      dragRef.current ? { id: dragRef.current.pointer, type: dragRef.current.pointerType } : null,
    retarget: (from, to) => {
      if (dragRef.current?.pointer !== from || dragRef.current.pointerType !== "pen") return false;
      dragRef.current.pointer = to;
      return true;
    },
    interrupt: interruptInput,
  });
  useEffect(() => {
    const node = surfaceRef.current;
    if (!node) return;
    return bindContactInput(node, {
      down: (e) => inputHandlers.current.down(e),
      move: (e) => inputHandlers.current.move(e),
      up: (e, cancel) => inputHandlers.current.up(e, cancel),
      active: () => inputHandlers.current.active(),
      retarget: (from, to) => inputHandlers.current.retarget(from, to),
      interrupt: () => inputHandlers.current.interrupt(),
    });
  }, [inputHandlers, surfaceRef]);
  function doubleClick(e: React.MouseEvent) {
    if (tool !== "select") return;
    const i = hit([...buffer.current.visible.values()], world(e), view.z);
    if (i && (i.kind === "note" || i.kind === "text")) openTextEditor(i);
  }
  return doubleClick;
}
