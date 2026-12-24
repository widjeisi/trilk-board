import { MAX_STROKE_POINTS } from "./stroke-codec.ts";
import { firstCharacters, TEXT_LIMIT } from "./text-limits.ts";
import { cleanRuns, formatting } from "./text-runs.ts";
import { type BoardItem } from "@/lib/board";
import { inkCreated } from "@/lib/ink-buffer";
import { cleanGeometry, validGeometry, geometryDependencies } from "@/lib/geometry";
import { cleanFillPaths } from "@/lib/fill";
import { canPrintMath, normalizeMath } from "@/lib/math-expression";
import { canPrint, normalizePrinted } from "@/lib/printed-text";
import { smoothingStep } from "@/lib/stroke-path";
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7;
// In-progress gestures and legacy input may be partial. Persisted objects
// must have the data required to render their particular kind.
type Box = { w: number; h: number };
export type ValidatedItem = BoardItem &
  (
    | { kind: "geometry"; geometry: NonNullable<BoardItem["geometry"]> }
    | { kind: "stroke"; points: NonNullable<BoardItem["points"]> }
    | ({ kind: "image"; assetId: string; text: string } & Box)
    | ({ kind: "fill"; paths: NonNullable<BoardItem["paths"]> } & Box)
    | ({ kind: "text" | "note" | "rect" | "ellipse" | "arrow"; text: string } & Box)
  );

function normalizeItem(a: BoardItem): ValidatedItem {
  if (
    !a ||
    typeof a.id !== "string" ||
    !/^[a-zA-Z0-9-]{1,80}$/.test(a.id) ||
    !["stroke", "text", "note", "rect", "ellipse", "arrow", "geometry", "image", "fill"].includes(a.kind) ||
    !finite(a.x) ||
    !finite(a.y) ||
    !/^#[0-9a-fA-F]{6}$/.test(a.color) ||
    !finite(a.size) ||
    a.size < 1 ||
    a.size > 100
  )
    throw Error("Некорректный объект");
  const b: BoardItem = {
    id: a.id,
    kind: a.kind,
    x: a.x,
    y: a.y,
    color: a.color,
    size: a.size,
    created: inkCreated(a.created, Date.now()),
  };
  if (typeof a.commit === "string" && /^[\w-]{1,80}$/.test(a.commit)) b.commit = a.commit;
  if (["fill", "geometry", "rect", "ellipse"].includes(a.kind)) {
    if (typeof a.fill === "string" && /^#[0-9a-fA-F]{6}$/.test(a.fill)) b.fill = a.fill;
    b.fillOpacity =
      typeof a.fillOpacity === "number" && a.fillOpacity >= 0.1 && a.fillOpacity <= 1 ? a.fillOpacity : 0.25;
  }
  switch (a.kind) {
    case "fill": {
      const { w, h } = a;
      if (!finite(w) || !finite(h) || w <= 0 || h <= 0) throw Error("Некорректный размер заливки");
      return { ...b, kind: a.kind, w, h, paths: cleanFillPaths(a.paths) };
    }
    case "image": {
      const { assetId, w, h } = a;
      if (
        typeof assetId !== "string" ||
        !/^[a-f0-9]{32}$/.test(assetId) ||
        !finite(w) ||
        !finite(h) ||
        w < 1 ||
        h < 1 ||
        w > 10000 ||
        h > 10000
      )
        throw Error("Некорректное изображение");
      return {
        ...b,
        kind: a.kind,
        assetId,
        w,
        h,
        text: firstCharacters(String(a.text || "Изображение"), 160),
      };
    }
    case "geometry": {
      if (!a.geometry) throw Error("Некорректная фигура");
      const item = { ...b, kind: a.kind, geometry: cleanGeometry(a.geometry) };
      const parents = geometryDependencies(item.geometry);
      if (parents.includes(item.id)) throw Error("Циклическое построение");
      if (!parents.length && !validGeometry(item, new Map([[item.id, item]])))
        throw Error("Вырожденная фигура");
      return item;
    }
    case "stroke":
      return normalizeStroke(a, b);
    default:
      return normalizeBox(a, b, a.kind);
  }
}

function normalizeStroke(a: BoardItem, b: BoardItem): ValidatedItem {
  if (
    !Array.isArray(a.points) ||
    !a.points.length ||
    a.points.length > MAX_STROKE_POINTS ||
    a.points.some((p) => !Array.isArray(p) || p.length !== 3 || !p.every(finite) || p[2] < 0 || p[2] > 1)
  )
    throw Error("Некорректный штрих");
  const brush = a.brush === "highlighter" || a.brush === "dashed" ? a.brush : "pen";
  if (brush === "pen" && a.calligraphy === true) b.calligraphy = true;
  if (a.smoothing !== undefined) b.smoothing = smoothingStep(a.smoothing);
  return { ...b, kind: "stroke", points: a.points.map((p) => [p[0], p[1], 0.5]), pressure: false, brush };
}

function normalizeBox(
  a: BoardItem,
  b: BoardItem,
  kind: "text" | "note" | "rect" | "ellipse" | "arrow",
): ValidatedItem {
  const w = finite(a.w) ? Math.max(-10000, Math.min(10000, a.w)) : 210;
  const h = finite(a.h) ? Math.max(-10000, Math.min(10000, a.h)) : 170;
  let text = String(a.text ?? "");
  if (Array.from(text).length > TEXT_LIMIT) throw Error("Слишком длинный текст");
  b.bold = !!a.bold;
  if (kind === "text" && a.printed) {
    const printable = a.math ? canPrintMath : canPrint;
    text = a.math ? normalizeMath(text) : normalizePrinted(text);
    if (!printable(text) || !finite(a.w) || !finite(a.h) || a.w < a.size || a.h < a.size)
      throw Error("Некорректный печатный текст");
    b.printed = true;
    if (a.calligraphy === true) b.calligraphy = true;
    if (a.math) b.math = true;
    b.alternatives = Array.isArray(a.alternatives)
      ? a.alternatives.filter((s) => typeof s === "string" && printable(s)).slice(0, 8)
      : [];
  } else if (kind === "note" || kind === "text") {
    if (a.italic === true) b.italic = true;
    if (a.underline === true) b.underline = true;
    if (a.align !== undefined) {
      if (!["left", "center", "right"].includes(a.align) || !finite(a.w) || a.w < 1 || a.w > 10000)
        throw Error("Некорректная область текста");
      b.align = a.align;
      if (a.runs !== undefined) Object.assign(b, formatting(cleanRuns(text, a.runs)));
    }
  }
  return { ...b, kind, w, h, text };
}

export class BoardInputError extends Error {}
export function cleanItem(item: BoardItem) {
  try {
    return normalizeItem(item);
  } catch {
    throw new BoardInputError("Некорректный объект доски");
  }
}
