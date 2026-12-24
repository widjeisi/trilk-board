"use client";
import { useLanguage } from "./language";
import { boardFont, textStyle } from "@/lib/board-text";
import { noteLayout, textLayout, type TextLine } from "@/lib/note-layout";
import { marks } from "@/lib/text-runs";
import { InlineEditor } from "./inline-editor";
import { BoardHeader } from "./board-header";
import { useAppearance } from "./appearance";
import { displayItem, displayColor, type Surface } from "@/lib/appearance";
import { AccessPanel } from "./access-panel";
import {
  Fragment,
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Check,
  Copy,
  Eraser,
  Expand,
  Hand,
  LoaderCircle,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  Settings2,
  StickyNote,
  Trash2,
  Type,
  Undo2,
  X,
  Minus,
  Pencil,
  ArrowRight,
  MoveUpRight,
  CheckCheck,
  CircleHelp,
  Highlighter,
  Shapes,
  PaintBucket,
  Radius,
} from "lucide-react";
import { printedPath, letteringTransform } from "@/lib/printed-text";
import { selectionBounds } from "@/lib/selection";
import { fillPathData } from "@/lib/fill";
import { imageUrl } from "@/lib/image-format";
import { BLUE, COLORS, type BoardItem } from "@/lib/board";
import { useBoard, bounds, type BoardController, type Tool } from "./use-board";
import {
  GeometryPanel,
  GeometryShape,
  GeometryControls,
  SourceGuide,
  ConstructionGuide,
} from "./geometry-panel";
import {
  GEO_LABELS,
  resolveGeometry,
  geometryForDisplay,
  ANNOTATION_TYPES,
  isTriangleShape,
  type ItemMap,
} from "@/lib/geometry";
import { Dialogs, type Modal } from "./dialogs";
import { MarkerOptions, PenOptions } from "./drawing-options";

function styledLine(line: TextLine, boldWeight: number) {
  return (
    line.parts?.map(({ text, flags }, index) => (
      <span
        key={index}
        style={{
          fontWeight: flags & marks.bold ? boldWeight : undefined,
          fontStyle: flags & marks.italic ? "italic" : undefined,
          textDecorationLine: flags & marks.underline ? "underline" : undefined,
        }}
      >
        {text}
      </span>
    )) ?? line.text
  );
}

function Shape({ item: i, roomId }: { item: BoardItem; roomId: string }) {
  const { t } = useLanguage();
  const b = bounds(i);
  if (i.kind === "fill")
    return (
      <svg className="board-fill" width="1" height="1" style={{ left: i.x, top: i.y }} data-fill-id={i.id}>
        <path
          d={fillPathData(i.paths || [])}
          fill={i.color}
          fillOpacity={i.fillOpacity ?? 0.25}
          fillRule="evenodd"
        />
      </svg>
    );
  // Private assets must load with the current board cookie, without an image proxy.
  if (i.kind === "image")
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        className="board-image"
        draggable={false}
        src={imageUrl(roomId, i.assetId!)}
        alt={i.text || t("Изображение")}
        loading="lazy"
        decoding="async"
        style={{ left: i.x, top: i.y, width: i.w, height: i.h }}
      />
    );
  if (i.kind === "text" && i.printed)
    return (
      <svg
        className="printed-text"
        style={{ left: i.x, top: i.y }}
        width="1"
        height="1"
        role="img"
        aria-label={i.text}
        data-printed-text={i.text}
        data-math={i.math ? "true" : undefined}
      >
        <path
          d={printedPath(i)}
          transform={letteringTransform(i)}
          fill="none"
          stroke={i.color}
          strokeWidth={i.size}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  if (i.kind === "text") {
    const style = textStyle(i.size, i.bold, i.italic);
    return (
      <div
        className="board-text"
        style={{
          left: i.x,
          top: i.y,
          color: i.color,
          width: i.align ? i.w : undefined,
          textAlign: i.align,
          fontFamily: boardFont,
          fontSize: i.size,
          fontWeight: style.fontWeight,
          fontStyle: i.italic ? "italic" : "normal",
          textDecorationLine: i.underline ? "underline" : undefined,
          letterSpacing: style.letterSpacing,
          lineHeight: style.lineHeight + "px",
        }}
      >
        {textLayout(i).lines.map((line, index) => (
          <Fragment key={index}>
            {index > 0 && "\n"}
            {styledLine(line, 750)}
          </Fragment>
        ))}
      </div>
    );
  }
  if (i.kind === "note") {
    const layout = noteLayout(i);
    return (
      <div
        className="board-note"
        style={{
          left: i.x,
          top: i.y,
          width: i.w ?? 215,
          height: layout.height,
          background: i.color,
          fontSize: i.size,
          fontWeight: i.bold ? 700 : 400,
          fontStyle: i.italic ? "italic" : undefined,
          textAlign: i.align,
        }}
      >
        {layout.rows.map((row, n) => (
          <div
            className={row.role === "number" ? "note-number" : row.role === "title" ? "note-title" : ""}
            style={{
              whiteSpace: "pre",
              lineHeight: row.lineHeight + "px",
              textDecorationLine: i.underline && row.text ? "underline" : undefined,
            }}
            key={n}
          >
            {row.text ? styledLine(row, 700) : "\u00a0"}
          </div>
        ))}
      </div>
    );
  }
  if (i.kind === "arrow")
    return (
      <svg className="board-shape arrow-shape" style={{ left: i.x, top: i.y }} width="1" height="1">
        <defs>
          <marker id={"head-" + i.id} markerWidth="9" markerHeight="9" refX="7" refY="4" orient="auto">
            <path d="M1 1L7 4L1 7" fill="none" stroke={i.color} strokeWidth="1.4" />
          </marker>
        </defs>
        <path
          d={`M0 0L${i.w} ${i.h}`}
          fill="none"
          stroke={i.color}
          strokeWidth={i.size}
          markerEnd={`url(#head-${i.id})`}
        />
      </svg>
    );
  return (
    <div
      className={"board-shape " + (i.kind === "ellipse" ? "ellipse" : "rectangle")}
      style={{
        left: b.x,
        top: b.y,
        width: b.w,
        height: b.h,
        borderColor: i.color,
        borderWidth: i.size,
        background: i.fill
          ? `color-mix(in srgb, ${i.fill} ${(i.fillOpacity ?? 0.25) * 100}%, transparent)`
          : undefined,
      }}
    />
  );
}
const tools: [Tool, typeof Pencil, string, string][] = [
  ["select", MousePointer2, "Выбор", "V"],
  ["hand", Hand, "Перемещение", "H"],
  ["pen", PenTool, "Перо", "P"],
  ["marker", Highlighter, "Маркер", "M"],
  ["fill", PaintBucket, "Заливка", "B"],
  ["eraser", Eraser, "Ластик", "E"],
  ["note", StickyNote, "Стикер", "N"],
  ["text", Type, "Текст", "T"],
  ["geometry", Shapes, "Геометрия", "G"],
  ["arrow", MoveUpRight, "Стрелка", "L"],
];
export default function BoardEntry() {
  const { language, ready, t } = useLanguage();
  useLayoutEffect(() => {
    if (!ready) return;
    document.documentElement.lang = language;
    document.title = "Trilk";
    document
      .querySelector('meta[name="description"]')
      ?.setAttribute(
        "content",
        t("Совместная бесконечная доска с поддержкой мыши, пера и сенсорного экрана."),
      );
  }, [language, ready, t]);
  const appearance = useAppearance();
  const [loginName, setLoginName] = useState<string>();
  const [invitation, setInvitation] = useState(false);
  const [authorized, setAuthorized] = useState<boolean | null>(null),
    [accessError, setAccessError] = useState("");
  useEffect(() => {
    let stopped = false;
    fetch("/api/access", { cache: "no-store", signal: AbortSignal.timeout(6000) })
      .then(async (response) => {
        const data = (await response.json()) as {
          authorized?: boolean;
          error?: string;
          invitation?: boolean;
        };
        if (!stopped) {
          setInvitation(data.invitation === true);
          setAuthorized(response.ok && data.authorized === true);
          setAccessError(response.status === 503 ? data.error || "Доступ временно недоступен" : "");
        }
      })
      .catch(() => {
        if (!stopped) {
          setAuthorized(false);
          setAccessError("Проверьте подключение и попробуйте ещё раз");
        }
      });
    const expired = () => {
      setAuthorized(false);
      setAccessError("Введите пароль, чтобы продолжить работу");
    };
    window.addEventListener("board-auth-required", expired);
    return () => {
      stopped = true;
      window.removeEventListener("board-auth-required", expired);
    };
  }, []);
  if (!ready) {
    return (
      <main className="access-page" aria-busy="true">
        <LoaderCircle className="spin" size={24} aria-hidden="true" />
      </main>
    );
  }
  return authorized ? (
    <Board appearance={appearance} loginName={loginName} />
  ) : (
    <AccessPanel
      loading={authorized === null}
      invitation={invitation}
      initialError={accessError}
      onUnlock={(name) => {
        setLoginName(name);
        setAccessError("");
        setAuthorized(true);
      }}
    />
  );
}
const RemoteCursors = memo(function RemoteCursors({
  cursors,
  view: v,
}: Pick<BoardController, "cursors" | "view">) {
  const people = useSyncExternalStore(cursors.subscribe, cursors.read, cursors.read);
  return people
    .filter((p) => p.x !== null && p.y !== null)
    .map((p) => (
      <div
        className="remote-cursor"
        key={p.id}
        style={{
          left: p.x! * v.z + v.x,
          top: p.y! * v.z + v.y,
          color: p.color === BLUE ? "var(--accent)" : p.color,
        }}
      >
        <MousePointer2 size={20} fill="currentColor" />
        <span
          style={
            p.color === BLUE
              ? { background: "var(--accent)", color: "var(--on-accent)" }
              : { background: p.color }
          }
        >
          {p.name}
        </span>
      </div>
    ));
});
const WorldLayer = memo(function WorldLayer({
  view: v,
  dimensions,
  roomId,
  geoSource,
  editingId,
  all,
  surface,
}: Pick<BoardController, "view" | "dimensions" | "roomId" | "geoSource"> & {
  all: ItemMap;
  surface: Surface;
  editingId?: string;
}) {
  const geometry = useMemo(() => geometryForDisplay(all), [all]);
  const items = useMemo(() => [...all.values()], [all]);
  const viewport = {
    x: -v.x / v.z - 20,
    y: -v.y / v.z - 20,
    w: (dimensions.w + 40) / v.z,
    h: (dimensions.h + 40) / v.z,
  };
  return (
    <div className="world-layer" style={{ transform: `translate(${v.x}px,${v.y}px) scale(${v.z})` }}>
      {[
        ...items.filter((i) => i.kind === "fill"),
        ...items.filter((i) => i.kind !== "stroke" && i.kind !== "fill" && i.id !== editingId),
      ].map((i) =>
        i.kind === "geometry" ? (
          <GeometryShape
            key={i.id}
            item={displayItem(i, surface)}
            geometry={geometry.get(i.id)}
            viewport={viewport}
            surface={surface}
          />
        ) : (
          <Shape key={i.id} item={displayItem(i, surface)} roomId={roomId} />
        ),
      )}
      {geoSource && <SourceGuide source={geoSource} all={all} viewport={viewport} />}
    </div>
  );
});
function Board({
  appearance,
  loginName,
}: {
  appearance: ReturnType<typeof useAppearance>;
  loginName?: string;
}) {
  const { language, t } = useLanguage();
  const { surface } = appearance.palette;
  const appRef = useRef<HTMLElement>(null),
    imageInput = useRef<HTMLInputElement>(null);
  // Let the browser scroll. Only change hover styling at the beginning and
  // end of a gesture, without re-rendering the board or blocking clicks.
  useEffect(() => {
    const root = appRef.current;
    if (!root) return;
    let active: HTMLElement | null = null;
    let timer: number | undefined;
    let lastScroll = 0;
    const finish = () => {
      window.clearTimeout(timer);
      timer = undefined;
      active?.removeAttribute("data-scrolling");
      active = null;
    };
    // Trackpad momentum can generate a scroll event every frame. Keep one
    // idle check pending instead of cancelling and scheduling it each time.
    const checkIdle = () => {
      const remaining = 110 - (performance.now() - lastScroll);
      if (remaining > 0) timer = window.setTimeout(checkIdle, Math.ceil(remaining));
      else finish();
    };
    const scroll = ({ target }: Event) => {
      if (target !== active) {
        if (
          !(target instanceof HTMLElement) ||
          !target.matches(".geometry-body, .floating-panel, .appearance-dialog, .modal")
        )
          return;
        finish();
        active = target;
        active.setAttribute("data-scrolling", "");
      }
      lastScroll = performance.now();
      timer ??= window.setTimeout(checkIdle, 110);
    };
    root.addEventListener("scroll", scroll, { capture: true, passive: true });
    return () => {
      root.removeEventListener("scroll", scroll, true);
      finish();
    };
  }, []);
  useEffect(() => {
    const root = appRef.current;
    if (!root) return;
    const preventNativeSelection = (event: Event) => {
      // Keyboard selection can start on the text node inside a formatted span.
      const target =
        event.target instanceof Element
          ? event.target
          : event.target instanceof Node
            ? event.target.parentElement
            : null;
      if (target?.closest('input,textarea,[contenteditable="true"],[contenteditable=""]')) return;
      event.preventDefault();
    };
    const events = ["selectstart", "dragstart", "contextmenu"];
    for (const type of events) root.addEventListener(type, preventNativeSelection);
    return () => {
      for (const type of events) root.removeEventListener(type, preventNativeSelection);
    };
  }, []);
  const { surfaceRef, baseRef, liveRef, ...b } = useBoard(appearance.palette, loginName);
  const [modal, setModal] = useState<Modal>(null),
    [showDrawingOptions, setShowDrawingOptions] = useState(false);
  const { showFill, setShowFill } = b;
  const [showGeometry, setShowGeometry] = useState(false);

  const { dimensions, roomId, geoSource } = b;
  const v = b.view,
    chosen = b.chosen,
    all: ItemMap = b.scene,
    bb = chosen ? bounds(chosen, all) : null;
  const selectionInset = chosen?.kind === "image" ? 0 : 6;
  const group = b.selectedItems,
    groupBox = group.length > 1 ? selectionBounds(group, all) : null;
  const geometryOpen = showGeometry;
  function cancelConstruction() {
    b.resetConstruction();
    if (b.tool === "geometry") b.setTool("select");
  }
  function closeGeometry() {
    setShowGeometry(false);
    // On narrow displays the panel covers the canvas. Folding it must leave the tool usable.
    if (dimensions.w > 860) cancelConstruction();
  }
  const [lastTool, setLastTool] = useState(b.tool);
  if (lastTool !== b.tool) {
    setLastTool(b.tool);
    if (b.tool === "marker") setShowDrawingOptions(true);
    if (b.tool !== "marker" && b.tool !== "pen") setShowDrawingOptions(false);
    if (b.tool === "geometry") setShowGeometry(true);
    if (["fill", "pen", "marker", "hand", "eraser", "text", "note"].includes(b.tool)) setShowGeometry(false);
  }
  function duplicate() {
    if (!chosen) return;
    const next = { ...structuredClone(chosen), id: crypto.randomUUID(), x: chosen.x + 25, y: chosen.y + 25 };
    if (next.geometry && ANNOTATION_TYPES.includes(next.geometry.type)) {
      next.x = chosen.x;
      next.y = chosen.y;
    } else if (next.geometry?.through || next.geometry?.ends?.some(Boolean)) {
      const resolved = resolveGeometry(chosen, all);
      if (resolved) {
        next.geometry.handles = resolved.handles.map((h) => [h[0] - chosen.x, h[1] - chosen.y]);
        delete next.geometry.through;
        delete next.geometry.ends;
      }
    }
    delete next.created;
    b.save(next);
  }

  return (
    <main
      ref={appRef}
      className="board-app"
      data-realtime-peers={b.realtimeStatus.peers}
      data-realtime-rtt={b.realtimeStatus.rtt ?? ""}
      data-stroke-ack-ms={b.realtimeStatus.delivery ?? ""}
    >
      <div
        ref={surfaceRef}
        className={`board-surface tool-${b.tool}`}
        onDragOver={(e) => {
          if (e.dataTransfer.types.includes("Files")) e.preventDefault();
        }}
        onDrop={b.dropImages}
        onDoubleClick={b.doubleClick}
        onContextMenu={(e) => e.preventDefault()}
        style={
          b.grid
            ? { backgroundSize: `${24 * v.z}px ${24 * v.z}px`, backgroundPosition: `${v.x}px ${v.y}px` }
            : { backgroundImage: "none" }
        }
      >
        <canvas ref={baseRef} className="ink-canvas" />
        <canvas ref={liveRef} className="ink-canvas live-canvas" />
        <WorldLayer
          surface={surface}
          view={v}
          dimensions={dimensions}
          roomId={roomId}
          geoSource={geoSource}
          editingId={b.edit?.item.id}
          all={b.worldScene}
        />
        {bb && chosen?.kind !== "geometry" && (
          <div
            className={"selection-box " + (chosen?.kind === "image" ? "image-selection" : "")}
            style={{
              left: bb.x * v.z + v.x - selectionInset,
              top: bb.y * v.z + v.y - selectionInset,
              width: bb.w * v.z + selectionInset * 2,
              height: bb.h * v.z + selectionInset * 2,
            }}
          >
            <i />
            <i />
            <i />
            <i />
            {b.tool === "select" &&
              (chosen?.kind === "note" || (chosen?.kind === "text" && !chosen.printed)) && (
                <>
                  <span className="text-grip left" />
                  <span className="text-grip right" />
                </>
              )}
          </div>
        )}
        {groupBox && (
          <>
            {group.map((item) => {
              const r = bounds(item, all);
              return (
                <div
                  key={item.id}
                  className="selected-object-outline"
                  data-selected-item={item.id}
                  style={{
                    left: r.x * v.z + v.x - 3,
                    top: r.y * v.z + v.y - 3,
                    width: r.w * v.z + 6,
                    height: r.h * v.z + 6,
                  }}
                />
              );
            })}
            <div
              className="selection-box group-selection"
              data-selected-count={group.length}
              style={{
                left: groupBox.x * v.z + v.x - 7,
                top: groupBox.y * v.z + v.y - 7,
                width: groupBox.w * v.z + 14,
                height: groupBox.h * v.z + 14,
              }}
            />
          </>
        )}
        {chosen?.kind === "geometry" && <GeometryControls item={chosen} all={all} view={v} />}
        <RemoteCursors cursors={b.cursors} view={v} />
      </div>
      {b.edit && <InlineEditor key={b.edit.item.id} board={b} edit={b.edit} />}
      <BoardHeader
        board={b}
        appRef={appRef}
        imageInput={imageInput}
        appearance={appearance}
        geometryOpen={geometryOpen}
        modal={modal}
        setModal={setModal}
      />
      <aside className="toolbar floating-panel" aria-label={t("Инструменты доски")}>
        {tools.map(([id, Icon, toolName, key]) => (
          <div key={id} className={id === "note" || id === "geometry" ? "tool-separator" : ""}>
            <button
              className={
                "tool-button " + (b.tool === id || (id === "geometry" && geometryOpen) ? "active" : "")
              }
              onClick={() => {
                if (id !== "geometry" || geometryOpen || b.tool !== "geometry") b.resetConstruction();
                if (id === "geometry") {
                  if (geometryOpen) {
                    setShowGeometry(false);
                    b.setTool("select");
                  } else {
                    setShowGeometry(true);
                    b.setTool("geometry");
                  }
                  setShowDrawingOptions(false);
                  return;
                }
                if (id === "fill") setShowFill(b.tool !== "fill" || !showFill);
                b.setTool(id);
                setShowGeometry(false);
                b.setSelected(null);
                if (id === "pen" || id === "marker") {
                  setShowDrawingOptions(b.tool === id ? !showDrawingOptions : true);
                } else setShowDrawingOptions(false);
              }}
              title={`${t(toolName)} (${key})`}
              aria-label={`${t(toolName)} (${key})`}
              aria-expanded={
                id === "fill"
                  ? b.tool === "fill" && showFill
                  : id === "geometry"
                    ? geometryOpen
                    : id === "pen" || id === "marker"
                      ? b.tool === id && showDrawingOptions
                      : undefined
              }
              aria-pressed={b.tool === id || (id === "geometry" && geometryOpen)}
            >
              <Icon size={22} strokeWidth={1.65} />
              <span className="tool-tooltip">
                {t(toolName)}
                <kbd>{key}</kbd>
              </span>
            </button>
          </div>
        ))}
      </aside>
      <input
        ref={imageInput}
        className="image-file-input"
        type="file"
        accept="image/png,image/jpeg,image/webp"
        multiple
        aria-label={t("Выбрать изображения")}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? []);
          e.currentTarget.value = "";
          if (!files.length) return;
          setShowGeometry(false);
          setShowDrawingOptions(false);
          void b.insertImages(files);
        }}
      />
      <div className="geometry-overlays">
        {geometryOpen && <GeometryPanel board={b} close={closeGeometry} />}
        {b.constructionHints && <ConstructionGuide board={b} close={cancelConstruction} />}
      </div>
      {b.tool === "pen" && showDrawingOptions && (
        <PenOptions
          presets={b.pen}
          surface={surface}
          close={() => setShowDrawingOptions(false)}
          calligraphy={b.calligraphy}
          toggleCalligraphy={b.toggleCalligraphy}
        />
      )}
      {b.tool === "marker" && showDrawingOptions && (
        <MarkerOptions presets={b.marker} surface={surface} close={() => setShowDrawingOptions(false)} />
      )}
      {b.tool === "fill" && showFill && (
        <div className="pen-options fill-options floating-panel">
          <div className="pen-options-title">
            <PaintBucket size={17} />
            <span>{t("Заливка")}</span>
            <span className="pencil-badge">B</span>
          </div>
          <div className="color-options">
            {COLORS.map((c) => (
              <button
                key={c}
                className={"color-swatch " + (b.fillColor === c ? "chosen" : "")}
                style={{ "--swatch": displayColor(c, surface) } as React.CSSProperties}
                onClick={() => b.setFillColor(c)}
                aria-label={`${t("Цвет заливки")} ${c}`}
                aria-pressed={b.fillColor === c}
              >
                {b.fillColor === c && <Check size={14} />}
              </button>
            ))}
          </div>
          <p className="fill-label">{t("Непрозрачность")}</p>
          <div className="fill-opacity">
            {[0.25, 0.5, 1].map((value) => (
              <button
                key={value}
                className={b.fillOpacity === value ? "chosen" : ""}
                onClick={() => b.setFillOpacity(value)}
                aria-pressed={b.fillOpacity === value}
                aria-label={`${t("Непрозрачность")} ${value * 100}%`}
              >
                {value * 100}%
              </button>
            ))}
          </div>
          <div className="fill-hint">
            <Radius size={19} />
            <span>{t("Нажмите внутри фигуры или замкнутой области из линий.")}</span>
          </div>
        </div>
      )}
      {groupBox && (
        <div
          className="object-options group-options floating-panel"
          style={{
            left: Math.max(90, Math.min(b.dimensions.w - 245, groupBox.x * v.z + v.x)),
            top: Math.max(100, groupBox.y * v.z + v.y - 53),
          }}
        >
          <span className="selection-count">
            {language === "en" ? `${group.length} selected` : `Выделено: ${group.length}`}
          </span>
          <button className="danger" onClick={b.removeSelected} aria-label={t("Удалить выделенные объекты")}>
            <Trash2 size={16} />
          </button>
          <button onClick={b.clearSelection} aria-label={t("Снять выделение")}>
            <X size={16} />
          </button>
        </div>
      )}
      {chosen && bb && (
        <div
          className="object-options floating-panel"
          style={{
            left: Math.max(90, Math.min(b.dimensions.w - 235, bb.x * v.z + v.x)),
            top:
              chosen.geometry && isTriangleShape(chosen.geometry.type)
                ? Math.max(59, bb.y * v.z + v.y - 67)
                : Math.max(100, bb.y * v.z + v.y - 53),
          }}
        >
          {chosen.geometry && (
            <span className="selected-geometry-name">{t(GEO_LABELS[chosen.geometry.type])}</span>
          )}
          {chosen.fill && (
            <button
              onClick={() => b.save({ ...chosen, fill: undefined }, chosen)}
              aria-label={t("Убрать заливку")}
            >
              <PaintBucket size={16} />
            </button>
          )}
          {(chosen.kind === "note" || chosen.kind === "text") && (
            <button onClick={() => b.openTextEditor(chosen)}>
              <Pencil size={15} />
              {t("Изменить")}
            </button>
          )}
          <button onClick={duplicate} aria-label={t("Дублировать")}>
            <Copy size={16} />
          </button>
          <button className="danger" onClick={() => b.remove(chosen)} aria-label={t("Удалить объект")}>
            <Trash2 size={16} />
          </button>
        </div>
      )}
      <button
        type="button"
        className="board-settings floating-panel"
        aria-haspopup="dialog"
        aria-label={t("Настройки")}
        onClick={() => setModal("settings")}
      >
        <Settings2 size={18} />
        {t("Настройки")}
      </button>
      <div className="bottom-right">
        <div className="undo-controls floating-panel">
          <button
            className="icon-button"
            onClick={b.undo}
            disabled={!b.canUndo}
            aria-label={t("Отменить")}
            title={`${t("Отменить")} (${b.shortcuts.undo})`}
          >
            <Undo2 size={19} />
          </button>
          <button
            className="icon-button"
            onClick={b.redo}
            disabled={!b.canRedo}
            aria-label={t("Повторить")}
            title={`${t("Повторить")} (${b.shortcuts.redo})`}
          >
            <Redo2 size={19} />
          </button>
        </div>
        <div className="zoom-controls floating-panel">
          <button className="icon-button" onClick={() => b.zoom(v.z / 1.2)} aria-label={t("Уменьшить")}>
            <Minus size={17} />
          </button>
          <button className="zoom-value" onClick={() => b.zoom(1)} title={t("Масштаб 100%")}>
            {Math.round(v.z * 100)}%
          </button>
          <button className="icon-button" onClick={() => b.zoom(v.z * 1.2)} aria-label={t("Увеличить")}>
            <Plus size={17} />
          </button>
          <span />
          <button className="icon-button" onClick={b.fit} aria-label={t("Показать всю доску")}>
            <Expand size={17} />
          </button>
        </div>
        <button
          className="help-button floating-panel"
          onClick={() => setModal("help")}
          aria-label={t("Справка")}
        >
          <CircleHelp size={19} />
        </button>
      </div>
      {b.toast && (
        <div className="toast" role="status">
          <CheckCheck size={17} />
          {t(b.toast)}
        </div>
      )}
      {b.saveError && !b.error && (
        <div className="error-banner" role="alert">
          {t(b.saveError)}
          {b.unsentCount > 0 && (
            <button onClick={b.exportDrafts}>
              {t("Скачать черновики")} ({b.unsentCount})
            </button>
          )}
          {b.unsentCount > 0 && <button onClick={() => setModal("drafts")}>{t("Просмотреть")}</button>}
          <button onClick={b.dismissSaveError}>{t("Закрыть")}</button>
        </div>
      )}
      {b.error && (
        <div className="error-banner" role="alert">
          {t(b.error)}
          <button onClick={b.newBoard}>
            {t("Новая доска")}
            <ArrowRight size={14} />
          </button>
        </div>
      )}
      <Dialogs board={b} modal={modal} close={() => setModal(null)} />
    </main>
  );
}
