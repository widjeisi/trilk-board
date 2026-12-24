"use client";
import { useLanguage } from "./language";
import { displayColor, seriesColor, type Surface } from "@/lib/appearance";
import { measurement, type Language } from "@/lib/language";
import { useState } from "react";
import { ChevronLeft, Shapes, Check, RotateCcw, Undo2, X } from "lucide-react";
import { COLORS, type BoardItem } from "@/lib/board";
import {
  resolveGeometry,
  resolveEdge,
  clipLine,
  controlLabels,
  GEO_LABELS,
  REGULAR_POLYGONS,
  TRIANGLE_SHAPES,
  TRIANGLE_TOOLS,
  isTriangleShape,
  regularSides,
  radialVertices,
  type GeoType,
  type ItemMap,
  type RenderedGeometry,
  type Rect,
  type EdgeRef,
} from "@/lib/geometry";
import type { BoardController } from "./use-board";
type Group = { label: string; types: readonly GeoType[]; longLabels?: boolean };
const SHAPES: Group[] = [
  {
    label: "Основные фигуры",
    longLabels: true,
    types: ["circle", "ellipse", "square", "rectangle", "rhombus", "parallelogram"],
  },
  { label: "Треугольники", longLabels: true, types: TRIANGLE_SHAPES },
  { label: "Трапеции", longLabels: true, types: ["trapezoid", "trapezoid-isosceles", "trapezoid-right"] },
  { label: "Правильные многоугольники", types: REGULAR_POLYGONS },
  { label: "Другие контуры", types: ["polygon", "star"] },
];
const CONSTRUCTIONS: Group[] = [
  {
    label: "Точки и линии",
    longLabels: true,
    types: ["point", "line", "segment", "parallel", "perpendicular", "intersection"],
  },
  {
    label: "Отметки и измерения",
    longLabels: true,
    types: ["angle", "midpoint", "segment-mark", "length", "angle-bisector", "perp-bisector"],
  },
  { label: "Окружность", types: ["center", "radius", "diameter", "chord", "tangent"] },
  { label: "Треугольник", longLabels: true, types: TRIANGLE_TOOLS },
];
const figureTypes = SHAPES.flatMap((group) => group.types);
const constructionTypes = CONSTRUCTIONS.flatMap((group) => group.types);
const SHORT: Partial<Record<GeoType, string>> = {
  polygon: "По вершинам",
  star: "Звезда",
  center: "Центр",
  incircle: "Вписанная",
  circumcircle: "Описанная",
  "triangle-bisector": "Биссектриса",
  triangle: "Произвольный",
  "triangle-isosceles": "Равнобедренный",
  "triangle-equilateral": "Равносторонний",
  "triangle-right": "Прямоугольный",
  trapezoid: "Произвольная",
  "trapezoid-isosceles": "Равнобедренная",
  "trapezoid-right": "Прямоугольная",
  parallel: "Параллельная",
  perpendicular: "Перпендикулярная",
};
function GeometryGlyph({ type }: { type: GeoType }) {
  const count = regularSides(type);
  if (count || type === "star") {
    const pts = radialVertices([16, 13.5], [16, 2], count || 10, type === "star");
    return (
      <svg width="32" height="27" viewBox="0 0 32 27" aria-hidden="true">
        <polygon
          points={pts.map((v) => v.join(",")).join(" ")}
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinejoin="round"
          fill="none"
        />
      </svg>
    );
  }
  const paths: Partial<Record<GeoType, string>> = {
    median: "M2 23L10 3L30 23ZM10 3L16 23M9 21V25M23 21V25",
    altitude: "M2 23L12 3L30 23ZM12 3V23M12 19H16V23",
    midline: "M2 23L14 3L30 23ZM8 13H22",
    "triangle-bisector": "M2 23L10 3L30 23ZM10 3L14 23M7 10Q13 12 16 9",
    centroid: "M2 23L13 3L30 23ZM13 3L16 23M2 23L21.5 13M30 23L7.5 13",
    orthocenter: "M2 23L14 3L30 23ZM14 3V23M2 23L19 9M14 20H17V23",
    incircle: "M2 23L16 2L30 23ZM9 16a7 7 0 1 0 14 0a7 7 0 1 0 -14 0",
    circumcircle: "M5 13a11 11 0 1 0 22 0a11 11 0 1 0 -22 0M5.6 16.6L16 2L25 19.3Z",
    chord: "M5 13a11 11 0 1 0 22 0a11 11 0 1 0 -22 0M9.7 22L26.3 9.1",
    tangent: "M7 15a9 9 0 1 0 18 0a9 9 0 1 0 -18 0M2 6H30M16 6V15M16 10H20V6",
    square: "M6 3H26V23H6Z",
    rectangle: "M3 6H29V20H3Z",
    rhombus: "M16 2L29 13L16 24L3 13Z",
    triangle: "M3 23L12 3L29 23Z",
    "triangle-isosceles": "M3 23L16 2L29 23Z",
    "triangle-equilateral": "M3 24L16 1.5L29 24Z",
    "triangle-right": "M4 3V23H29ZM4 18H9V23",
    parallelogram: "M10 4H29L22 22H3Z",
    trapezoid: "M10 4H25L29 22H3Z",
    "trapezoid-isosceles": "M10 4H22L29 22H3Z",
    "trapezoid-right": "M4 4H22L29 22H4ZM4 18H8V22",
    line: "M1 22L31 3",
    segment: "M5 21L27 5",
    parallel: "M2 12L23 2M9 25L30 15",
    perpendicular: "M2 22L30 8M9 2L23 27M15 15L18 21L24 18",
    polygon: "M3 12L12 2L27 6L30 22L8 25Z",
    angle: "M4 3V23H29M4 16Q11 16 11 23",
    center: "M13 13H19M16 10V16M5 13a11 11 0 1 0 22 0a11 11 0 1 0 -22 0",
    midpoint: "M3 21L29 5M13 13H19M16 10V16",
    "angle-bisector": "M3 3V24H29M3 24L24 3M3 15Q12 15 12 24",
    "perp-bisector": "M3 13H29M16 2V25M16 17H20V13",
    intersection: "M3 3L29 23M3 23L29 3M13 13H19M16 10V16",
    "segment-mark": "M3 20L29 6M12 8L20 19M16 6L24 17",
    length: "M4 7V22M28 7V22M4 14H28M8 10L4 14L8 18M24 10L28 14L24 18",
    radius: "M16 13H28M16 11V15M4 13a12 12 0 1 0 24 0a12 12 0 1 0 -24 0",
    diameter: "M4 13H28M4 13a12 12 0 1 0 24 0a12 12 0 1 0 -24 0",
  };
  return (
    <svg
      width="32"
      height="27"
      viewBox="0 0 32 27"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {type === "ellipse" ? (
        <ellipse cx="16" cy="13.5" rx="13" ry="8" />
      ) : type === "circle" ? (
        <circle cx="16" cy="13.5" r="10.5" />
      ) : type === "point" ? (
        <>
          <circle cx="16" cy="13.5" r="3" fill="currentColor" />
          <path d="M22 6L24 2L26 6M23 5H25" />
        </>
      ) : (
        <path d={paths[type]} />
      )}
    </svg>
  );
}
function geometryHint(b: BoardController, language: Language) {
  if (isTriangleShape(b.geoTool)) {
    if (b.geoTool === "triangle") {
      if (b.geoDraft.length === 1) return "Поставьте вторую вершину B";
      if (b.geoDraft.length === 2) return "Поставьте третью вершину C";
      return "Потяните по доске или укажите 3 точки";
    }
    return b.geoDraft.length ? "Укажите второй угол рамки" : "Потяните по доске или укажите 2 точки";
  }
  const hints: Partial<Record<GeoType, string>> = {
    polygon:
      b.geoDraft.length < 3
        ? "Укажите от 3 до 12 вершин. Для замыкания нажмите на первую."
        : language === "en"
          ? `${b.geoDraft.length} vertices. Click the first to close the polygon.`
          : `Вершин — ${b.geoDraft.length}. Нажмите на первую, чтобы замкнуть контур.`,
    star: "Потяните от центра к лучу звезды. Внешняя точка задаёт размер и поворот.",
    median: "Нажмите на вершину треугольника. Медиана пройдёт к середине противоположной стороны.",
    altitude: "Выберите вершину. Высота опустится на противоположную сторону или её продолжение.",
    midline: "Выберите вершину треугольника. Отрезок соединит середины двух соседних сторон.",
    "triangle-bisector":
      "Нажмите на вершину. Биссектриса разделит угол пополам и дойдёт до противоположной стороны.",
    centroid: "Нажмите внутри треугольника, чтобы отметить точку пересечения медиан.",
    orthocenter: "Нажмите внутри треугольника, чтобы отметить точку пересечения высот.",
    incircle: "Нажмите внутри треугольника. Окружность коснётся всех трёх сторон.",
    circumcircle: "Нажмите внутри треугольника. Окружность пройдёт через три вершины.",
    tangent: "Нажмите на окружность в точке касания.",
    chord: b.geoDraft.length
      ? "Выберите вторую точку на той же окружности."
      : "Выберите первую точку на окружности.",
    angle: `Укажите три точки. Вершина угла — вторая.`,
    "angle-bisector": `Укажите три точки. Вершина угла — вторая.`,
    center: "Нажмите на окружность или эллипс.",
    midpoint: "Нажмите на отрезок / сторону или укажите 2 точки.",
    "perp-bisector": "Выберите отрезок / сторону или укажите 2 точки.",
    length: "Выберите отрезок / сторону или укажите 2 точки. Клетка сетки = 1 ед.",
    "segment-mark": "Нажмите на отрезок или сторону фигуры.",
    intersection: b.geoParents.length
      ? "Выберите вторую прямую, сторону или окружность."
      : "Выберите первую прямую, сторону или окружность.",
    radius: b.geoParents.length ? "Укажите направление радиуса." : "Выберите окружность.",
    diameter: b.geoParents.length ? "Укажите направление диаметра." : "Выберите окружность.",
  };
  if (b.geoDraft.length && b.geoTool !== "polygon" && !hints[b.geoTool]) return "Укажите вторую точку.";
  if (regularSides(b.geoTool)) return "Потяните от центра к вершине, чтобы задать размер и поворот.";
  if (b.geoTool === "parallel" || b.geoTool === "perpendicular")
    return b.geoSource
      ? "Укажите точку, через которую пройдёт прямая."
      : "Выберите прямую, отрезок или сторону фигуры.";
  if (b.geoTool === "point") return "Нажмите на холст, чтобы поставить точку.";
  if (b.geoTool === "circle") return "Потяните от центра к точке окружности или укажите две точки.";
  return hints[b.geoTool] ?? "Протяните фигуру на холсте или укажите две точки.";
}

export function ConstructionGuide({ board: b, close }: { board: BoardController; close: () => void }) {
  const { language, t } = useLanguage();
  if (b.tool !== "geometry") return null;
  const n = Math.max(b.geoDraft.length, b.geoParents.length, b.geoSource ? 1 : 0);
  const stepCount = ["triangle", "angle", "angle-bisector"].includes(b.geoTool) ? 3 : 2;
  return (
    <div className="construction-guide floating-panel">
      <span className="construction-icon">
        <GeometryGlyph type={b.geoTool} />
      </span>
      <div role="status" aria-live="polite">
        <strong>
          {t(GEO_LABELS[b.geoTool])}
          {n > 0 && b.geoTool !== "polygon" && (
            <span>
              {" "}
              · {n + 1} {t("из")} {stepCount}
            </span>
          )}
        </strong>
        {b.triangleError && b.geoTool === "triangle" ? (
          <span className="triangle-error">{t(b.triangleError)}</span>
        ) : (
          <span>{t(geometryHint(b, language))}</span>
        )}
      </div>
      {n > 0 && (
        <button
          className="icon-button"
          onClick={b.undo}
          title={t("Отменить шаг")}
          aria-label={t("Отменить шаг")}
        >
          <Undo2 size={17} />
        </button>
      )}
      <button
        className="icon-button"
        onClick={close}
        title={t("Отменить построение")}
        aria-label={t("Выйти из построения")}
      >
        <X size={16} />
      </button>
    </div>
  );
}

export function GeometryPanel({ board: b, close }: { board: BoardController; close: () => void }) {
  const { t } = useLanguage();
  const [tab, setTab] = useState<"figures" | "constructions">(
    constructionTypes.includes(b.geoTool) ? "constructions" : "figures",
  );
  const started = Boolean(b.geoSource || b.geoParents.length || b.geoDraft.length);
  const tile = (type: GeoType) => {
    const chosen = b.geoTool === type && b.tool === "geometry";
    return (
      <button
        key={type}
        className={"geo-tile" + (chosen ? " chosen" : "")}
        onClick={() => b.chooseGeometry(type)}
        title={t(GEO_LABELS[type])}
        aria-label={t(GEO_LABELS[type])}
        aria-pressed={chosen}
      >
        <GeometryGlyph type={type} />
        <span>
          {regularSides(type) ? regularSides(type) + t(" сторон") : t(SHORT[type] || GEO_LABELS[type])}
        </span>
      </button>
    );
  };
  return (
    <aside className="geometry-panel floating-panel" aria-label={t("Панель геометрии")}>
      <div className="geometry-header">
        <Shapes size={18} />
        <b>{t("Геометрия")}</b>
        <span>{figureTypes.length + constructionTypes.length + t(" инструментов")}</span>
        {started && (
          <button
            className="icon-button small"
            onClick={b.resetConstruction}
            aria-label={t("Начать построение заново")}
          >
            <RotateCcw size={15} />
          </button>
        )}
        <button className="icon-button small" onClick={close} aria-label={t("Свернуть геометрию")}>
          <ChevronLeft size={16} />
        </button>
      </div>
      <div className="geometry-tabs" role="tablist" aria-label={t("Разделы геометрии")}>
        <button role="tab" aria-selected={tab === "figures"} onClick={() => setTab("figures")}>
          {t("Фигуры")}
        </button>
        <button role="tab" aria-selected={tab === "constructions"} onClick={() => setTab("constructions")}>
          {t("Построения")}
        </button>
      </div>
      <div className="geometry-body" role="tabpanel" key={tab}>
        {(tab === "figures" ? SHAPES : CONSTRUCTIONS).map((group) => (
          <section key={group.label}>
            <h3>{t(group.label)}</h3>
            <div className={group.longLabels ? "geometry-grid long-labels" : "geometry-grid"}>
              {group.types.map(tile)}
            </div>
          </section>
        ))}
      </div>
      <div className="geometry-footer">
        <div className="geometry-extra">
          {["angle", "segment-mark"].includes(b.geoTool) && (
            <div className="geo-mark-options">
              <span>{t("Отметок")}</span>
              {[1, 2, 3].map((n) => (
                <button key={n} className={b.geoMarks === n ? "chosen" : ""} onClick={() => b.setGeoMarks(n)}>
                  {n}
                </button>
              ))}
            </div>
          )}
          <button
            role="switch"
            aria-label={t("Ровные фигуры")}
            aria-checked={b.autoShapes}
            className={"geo-auto-shapes " + (b.autoShapes ? "chosen" : "")}
            onClick={b.toggleShapePreference}
          >
            <Shapes size={16} />
            <span>{t("Выравнивать от руки")}</span>
            <i aria-hidden="true" />
          </button>
        </div>
        <div className="geometry-style">
          <div className="geo-colors">
            {COLORS.map((c) => (
              <button
                key={c}
                style={{ background: displayColor(c, b.appearanceSurface) }}
                onClick={() => b.setGeoColor(c)}
                aria-label={t("Цвет геометрии ") + c}
              >
                {b.geoColor === c && <Check size={12} />}
              </button>
            ))}
          </div>
          <div className="geo-widths">
            {[1, 2, 3, 4].map((n) => (
              <button
                key={n}
                className={b.geoWidth === n ? "chosen" : ""}
                onClick={() => b.setGeoWidth(n)}
                aria-label={t("Линия ") + n + t(" пикселя")}
              >
                <i style={{ height: n }} />
              </button>
            ))}
          </div>
        </div>
      </div>
    </aside>
  );
}

export function GeometryShape({
  item,
  geometry: g,
  viewport,
  surface,
}: {
  item: BoardItem;
  geometry?: RenderedGeometry;
  viewport: Rect;
  surface: Surface;
}) {
  const { language } = useLanguage();
  if (!g) return null;
  const common = {
    stroke: g.annotationColor === undefined ? item.color : seriesColor(g.annotationColor, surface),
    strokeWidth: item.size,
    fill: item.fill || "none",
    fillOpacity: item.fillOpacity ?? 0.25,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
  };
  let child;
  if (g.paths)
    child = (
      <>
        {g.paths.map((pts, n) => (
          <path
            key={n}
            d={pts.map((p, i) => `${i ? "L" : "M"}${p[0]} ${p[1]}`).join(" ")}
            {...common}
            fill="none"
          />
        ))}
      </>
    );
  else if (g.kind === "ellipse")
    child = (
      <ellipse
        cx={g.vertices[0][0]}
        cy={g.vertices[0][1]}
        rx={g.radii![0]}
        ry={g.radii![1]}
        transform={`rotate(${(g.rotation! * 180) / Math.PI} ${g.vertices[0].join(" ")})`}
        {...common}
      />
    );
  else if (g.kind === "circle")
    child = <circle cx={g.vertices[0][0]} cy={g.vertices[0][1]} r={g.radius} {...common} />;
  else if (g.kind === "point")
    child = (
      <circle cx={g.vertices[0][0]} cy={g.vertices[0][1]} r={Math.max(3, item.size + 1)} fill={item.color} />
    );
  else {
    const pts = g.kind === "line" ? clipLine(g.vertices[0], g.vertices[1], viewport) : g.vertices;
    if (!pts) return null;
    child = (
      <path
        d={pts.map((p, n) => `${n ? "L" : "M"}${p[0]} ${p[1]}`).join(" ") + (g.kind === "polygon" ? "Z" : "")}
        {...common}
      />
    );
  }
  return (
    <svg
      className="geometry-shape"
      width="1"
      height="1"
      data-geometry-type={item.geometry!.type}
      data-geometry-id={item.id}
    >
      {child}
      {g.marking && (
        <g
          aria-hidden="true"
          fill="none"
          stroke={item.color}
          strokeWidth={Math.max(1.5, Math.min(2.5, item.size))}
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          {g.marks.map(({ kind, points, text, colorIndex }, index) =>
            kind === "tag" ? (
              <text
                key={index}
                data-mark={kind}
                x={points[0][0]}
                y={points[0][1]}
                fontSize={12}
                fontWeight={600}
                fill={colorIndex === undefined ? item.color : seriesColor(colorIndex, surface)}
                stroke="none"
                textAnchor="middle"
                dominantBaseline="central"
              >
                {text}
              </text>
            ) : kind === "point" ? (
              <circle
                key={index}
                data-mark={kind}
                cx={points[0][0]}
                cy={points[0][1]}
                r={3}
                fill={item.color}
                stroke="none"
              />
            ) : (
              <polyline
                key={index}
                data-mark={kind}
                stroke={colorIndex === undefined ? undefined : seriesColor(colorIndex, surface)}
                strokeDasharray={kind === "guide" ? "5 5" : undefined}
                points={points.map((p) => p.join(",")).join(" ")}
              />
            ),
          )}
        </g>
      )}
      {g.label && (
        <text
          x={g.label.at[0]}
          y={g.label.at[1]}
          fill={item.color}
          fontSize="14"
          fontWeight="500"
          textAnchor="middle"
          stroke="var(--canvas)"
          strokeWidth="4"
          paintOrder="stroke"
          strokeLinejoin="round"
        >
          {measurement(g.label.text, language)}
        </text>
      )}
    </svg>
  );
}
export function GeometryControls({
  item,
  all,
  view,
}: {
  item: BoardItem;
  all: ItemMap;
  view: { x: number; y: number; z: number };
}) {
  const { t } = useLanguage();
  const g = resolveGeometry(item, all);
  if (!g) return null;
  const labels = controlLabels(item.geometry!);
  const p = (a: number[]) => [a[0] * view.z + view.x, a[1] * view.z + view.y];
  return (
    <svg className="geometry-controls" width="1" height="1" aria-label={t("Опорные точки фигуры")}>
      {(g.kind === "circle" || !!regularSides(item.geometry!.type) || item.geometry!.type === "star") && (
        <path
          d={`M${p(g.handles[0]).join(" ")}L${p(g.handles[1]).join(" ")}`}
          stroke="var(--accent-border)"
          strokeWidth="1"
          strokeDasharray="4 4"
        />
      )}
      {g.handles.map((h, n) => {
        const [x, y] = p(h);
        return (
          <g key={n} data-geometry-handle={n}>
            <circle
              cx={x}
              cy={y}
              r="5"
              fill="var(--panel)"
              stroke={g.editable[n] ? "var(--accent)" : "var(--muted)"}
              strokeWidth="1.8"
            />
            <text
              x={x + 9}
              y={y - 9}
              fill="var(--muted)"
              fontSize="10"
              fontWeight="600"
              stroke="var(--panel)"
              strokeWidth="3"
              paintOrder="stroke"
            >
              {labels[n] || String(n + 1)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}
export function SourceGuide({ source, all, viewport }: { source: EdgeRef; all: ItemMap; viewport: Rect }) {
  const edge = resolveEdge(source, all);
  if (!edge) return null;
  const pts = edge.infinite ? clipLine(edge.a, edge.b, viewport) : [edge.a, edge.b];
  if (!pts) return null;
  return (
    <svg className="geometry-shape" width="1" height="1">
      <path
        d={`M${pts[0].join(" ")}L${pts[1].join(" ")}`}
        fill="none"
        stroke="var(--accent)"
        strokeWidth="6"
        opacity=".25"
      />
    </svg>
  );
}
