"use client";
import { currentLanguage } from "@/lib/language";
import { defaultPalette, displayItem, type Palette } from "@/lib/appearance";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { browserShortcuts, historyShortcut, letterKey } from "@/lib/shortcuts";
import { measureFrame } from "@/lib/sync-metrics";
import { participantName } from "@/lib/participant";
import { DEFAULT_INK_LIMIT, bufferUnits } from "@/lib/ink-buffer";
import {
  BLUE,
  COLORS,
  DEFAULT_BOARD_TITLE,
  bufferedItems,
  seedItems,
  drawStroke,
  type BoardItem,
  type Point,
} from "@/lib/board";
import { drawGeometry, dependentIds, type XY } from "@/lib/geometry";
import { RoomCursors } from "@/lib/room-cursors";
import { startRoomSession, type Person } from "@/lib/room-session";
import { InkRenderer } from "@/lib/ink-renderer";
import { DragLayer, projectWorld } from "@/lib/board-preview";
import { readTicket, clearTickets } from "@/lib/board-drafts";
import { RealtimeInk } from "@/lib/realtime";
import { exportBoardPNG } from "@/lib/export-board";
import { useConstruction } from "./use-construction";
import { useBoardImages } from "./use-board-images";
import { selectionRect, translateSelection } from "@/lib/selection";
import { ShapeRecognitionQueue } from "@/lib/shape-recognition";
import { BoardDocument, type Change } from "@/lib/board-document";
import { useBoardCamera } from "./use-board-camera";
import { useBoardHistory } from "./use-board-history";
import { useBoardGestures, type Drag } from "./use-board-gestures";
import { useBoardWrites } from "./use-board-writes";
import { useLatest } from "./use-latest";
export { bounds } from "@/lib/selection";
export type Tool =
  | "select"
  | "hand"
  | "pen"
  | "marker"
  | "fill"
  | "eraser"
  | "note"
  | "text"
  | "rect"
  | "ellipse"
  | "arrow"
  | "geometry";
const uid = () => crypto.randomUUID();
function store(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {}
}
// A new tab inherits this browser's defaults. Open participants keep independent preferences.
function useBoardOption(key: string, defaultValue = true) {
  const [enabled, setEnabled] = useState(() => {
    for (const storage of ["sessionStorage", "localStorage"] as const) {
      try {
        const saved = window[storage].getItem(key);
        if (saved === "on" || saved === "off") return saved === "on";
      } catch {
        /* Storage is optional. */
      }
    }
    return defaultValue;
  });
  useLayoutEffect(() => {
    try {
      sessionStorage.setItem(key, enabled ? "on" : "off");
    } catch {
      /* Keep the preference in memory. */
    }
  }, [enabled, key]);
  function change(next: boolean) {
    setEnabled(next);
    store(key, next ? "on" : "off");
  }
  return [enabled, change] as const;
}

type BrushPreset = { color: string; size: number };

function useBrushPresets(initial: BrushPreset[]) {
  const [presets, setPresets] = useState(initial);
  const [index, choose] = useState(0);
  function update(patch: Partial<BrushPreset>) {
    setPresets((current) => current.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  }
  return { presets, index, choose, update, selected: presets[index] };
}

const penDefaults = [
  { color: BLUE, size: 3 },
  { color: COLORS[1], size: 3 },
  { color: COLORS[2], size: 6 },
];
const markerDefaults = [
  { color: COLORS[5], size: 24 },
  { color: BLUE, size: 16 },
  { color: COLORS[2], size: 32 },
];

function createRoom() {
  return fetch("/api/rooms", { method: "POST", headers: { "X-Trilk-Language": currentLanguage() } });
}

export function useBoard(palette: Palette = defaultPalette, loginName?: string) {
  const shortcuts = useMemo(() => browserShortcuts(), []);
  const [roomId, setRoomId] = useState(""),
    [title, setTitle] = useState(() => (currentLanguage() === "en" ? "New board" : DEFAULT_BOARD_TITLE)),
    [tool, setTool] = useState<Tool>("pen"),
    [fillColor, setFillColor] = useState(BLUE);
  const pen = useBrushPresets(penDefaults);
  const marker = useBrushPresets(markerDefaults);
  const { color, size } = (tool === "marker" ? marker : pen).selected;
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const selected = selectedIds.length === 1 ? selectedIds[0] : null;
  function setSelected(id: string | null) {
    setSelectedIds(id ? [id] : []);
  }
  const [cursors] = useState(() => new RoomCursors());
  const [people, setPeople] = useState<Person[]>([]),
    [connected, setConnected] = useState(false),
    [limit, setLimit] = useState(DEFAULT_INK_LIMIT),
    [reserveUnits, setReserveUnits] = useState(0),
    [name, setName] = useState(() => participantName(loginName)),
    [toast, setToast] = useState(""),
    [error, setError] = useState("");
  const [calligraphy, setCalligraphy] = useState(false),
    [autoShapes, setAutoShapes] = useState(false);
  const shapes = useRef<ShapeRecognitionQueue | null>(null);
  const [fillOpacity, setFillOpacity] = useState(0.25),
    [showFill, setShowFill] = useState(true),
    [realtimeStatus, setRealtimeStatus] = useState<{
      peers: number;
      rtt: number | null;
      delivery: number | null;
    }>({ peers: 0, rtt: null, delivery: null });
  const atomicPending = useRef(0);
  const [grid, setGrid] = useBoardOption("trilk-grid");
  const [constructionHints, setConstructionHints] = useBoardOption("trilk-construction-hints");

  const [previews] = useState(() => new DragLayer());
  const [edit, setEdit] = useState<{ item: BoardItem; isNew: boolean } | null>(null);
  const initial = useMemo(() => new Map(seedItems(currentLanguage()).map((i) => [i.id, i])), []);
  const itemsRef = useRef(initial);
  const buffer = useRef({ visible: initial, hidden: new Set<string>() });
  const projected = useRef(initial);
  const [scene, setScene] = useState(initial);
  const [worldScene, setWorldScene] = useState(() => projectWorld(initial));
  const [editable, setEditable] = useState(initial);
  const items = useMemo(() => [...scene.values()], [scene]);
  const inkCount = useMemo(() => items.reduce((n, i) => n + bufferUnits(i), 0), [items]);
  function available(id: string) {
    const gesture = drag.current;
    return (
      !pending.current.has("*") &&
      !pending.current.has(id) &&
      gesture?.before?.id !== id &&
      !gesture?.beforeGroup?.some((i) => i.id === id) &&
      !gesture?.erased?.some((e) => e.before?.id === id)
    );
  }
  const projectionPending = useRef(false);
  function projectScene() {
    projectionPending.current = false;
    const local = new Map(buffer.current.visible);
    const gesture = drag.current;
    const preview =
      gesture?.delta && gesture.beforeGroup
        ? translateSelection(gesture.beforeGroup, ...gesture.delta)
        : gesture?.preview;
    if (preview) for (const item of preview) if (local.has(item.id)) local.set(item.id, item);
    projected.current = previews.project(local, available);
    setEditable(local);
    const nextScene = projected.current;
    setScene(nextScene);
    setWorldScene((previous) => projectWorld(nextScene, previous));
    dirty.current = true;
    liveDirtyRef.current = true;
  }
  const baseRef = useRef<HTMLCanvasElement>(null),
    liveRef = useRef<HTMLCanvasElement>(null),
    surfaceRef = useRef<HTMLDivElement>(null);
  const drag = useRef<Drag | null>(null),
    active = useRef<BoardItem | null>(null),
    dirty = useRef(true),
    liveDirtyRef = useRef(true),
    cursor = useRef(-1),
    position = useRef<Point | null>(null),
    client = useRef(""),
    init = useRef(false);
  const clockOffset = useRef(0),
    lastBirth = useRef(0),
    settingsPending = useRef(0);
  const space = useRef(false),
    syncNow = useRef(() => {}),
    remote = useRef<Person[]>([]);
  const documentState = useRef(new BoardDocument()),
    generation = useRef<number | null>(null);
  const [ready, setReady] = useState(false);
  const reloadEpoch = useRef(0);
  function invalidate() {
    reloadEpoch.current++;
    cursor.current = -1;
  }
  const bridge = useRef<RealtimeInk | null>(null),
    signalCursor = useRef(0),
    nameRef = useLatest(name);
  const {
    pendingCount,
    unsent,
    saveError,
    enqueue,
    pending,
    edits,
    serial,
    writer: writerRef,
    restoreDrafts,
    interruptEditor,
    trackDraft,
    discardDraft,
    exportDrafts,
    dismissSaveError,
  } = useBoardWrites({
    roomId,
    ready,
    generation,
    bridge,
    syncNow,
    invalidate,
    notify,
    peerCount: () => remote.current.length,
    setConnected,
  });
  const camera = useBoardCamera({ surfaceRef, buffer, itemsRef, connected });
  const { view, dimensions, world, zoom, fit, panForText } = camera;
  useLayoutEffect(() => {
    dirty.current = true;
    liveDirtyRef.current = true;
  }, [view, dimensions, scene, palette]);
  const commands = useBoardHistory({
    ready: ready && !!roomId,
    itemsRef,
    clockOffset,
    lastBirth,
    cursor,
    generation,
    bridge,
    atomicPending,
    isDragging: () => !!drag.current,
    getLimit: () => current.current.limit,
    refresh,
    notify,
    enqueue,
    serial,
  });
  const { history, resetHistory, trimHistory, save, replaceAtomically, commitGroup, replay } = commands;
  const construction = useConstruction({
    itemsRef,
    zoomLevel: view.z,
    constructionHints,
    active,
    liveDirty: liveDirtyRef,
    isDragging: () => !!drag.current,
    save,
    replaceAtomically,
    notify,
    setSelected,
    setTool,
  });
  const {
    geoTool,
    geoColor,
    setGeoColor,
    geoWidth,
    setGeoWidth,
    geoSource,
    triangleError,
    geoDraft,
    geoMarks,
    setGeoMarks,
    geoParents,
    undoConstruction,
    resetConstruction,
    chooseGeometry,
  } = construction;
  const current = useLatest({
    palette,
    view,
    tool,
    color,
    size,
    roomId,
    edit,
    limit,
    geoTool,
    geoDraft,
    geoSource,
    geoParents,
  });
  const { uploadCount, insertImages, dropImages, cancelImages } = useBoardImages({
    current,
    ready,
    notify,
    world,
    onInserted(item) {
      if (!save(item)) return;
      setSelected(item.id);
      resetConstruction();
      setTool("select");
    },
  });
  function refresh() {
    buffer.current = bufferedItems(itemsRef.current, current.current.limit, bridge.current?.ink.values());
    projectScene();
  }
  function updateLimit(value: number) {
    if (current.current.limit === value) return;
    current.current.limit = value;
    setLimit(value);
    refresh();
  }
  function selectedItems() {
    return selectedIds
      .map((id) => buffer.current.visible.get(id))
      .filter((i): i is BoardItem => !!i && !i.fading);
  }
  function restoreDrag() {
    const d = drag.current;
    if (!d) return;
    if (d.erased) {
      for (const change of d.erased) if (change.before) itemsRef.current.set(change.before.id, change.before);
      refresh();
    }
    if (d.beforeGroup || d.before) {
      d.preview = undefined;
      d.delta = undefined;
      projectScene();
    }
    if (d.type === "marquee") setSelectedIds(d.selectionBefore || []);
  }

  const toastTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(toastTimer.current), []);
  function notify(s: string) {
    clearTimeout(toastTimer.current);
    setToast(s);
    toastTimer.current = setTimeout(() => setToast(""), 3600);
  }
  function toggleShapePreference() {
    shapes.current?.cancel();
    setAutoShapes((v) => {
      store("trilk-auto-shapes", v ? "off" : "on");
      return !v;
    });
  }
  function toggleAutoShapes() {
    toggleShapePreference();
    if (!autoShapes) {
      setTool("pen");
      setSelected(null);
      resetConstruction();
    }
  }
  function toggleCalligraphy() {
    shapes.current?.cancel();
    setCalligraphy((value) => {
      store("trilk-calligraphy", value ? "off" : "on");
      return !value;
    });
    setTool("pen");
  }
  useEffect(() => {
    if (!init.current) {
      init.current = true;
      client.current = uid();
      (async () => {
        await Promise.resolve();
        try {
          if (loginName !== undefined) store("trilk-name", loginName);
          else
            setName(
              participantName(
                localStorage.getItem("trilk-name") || (currentLanguage() === "en" ? "User" : ""),
              ),
            );
          setCalligraphy(localStorage.getItem("trilk-calligraphy") === "on");
          setAutoShapes(localStorage.getItem("trilk-auto-shapes") === "on");
        } catch {}
        let id = new URL(location.href).searchParams.get("board");
        if (!id) {
          try {
            id = localStorage.getItem("trilk-last-board");
          } catch {}
        }
        if (!id || !/^[a-f0-9]{32}$/.test(id)) {
          const r = await createRoom();
          if (!r.ok) throw Error("Не удалось создать доску");
          id = ((await r.json()) as { id: string }).id;
        }
        const url = new URL(location.href);
        url.searchParams.set("board", id!);
        window.history.replaceState({}, "", url);
        store("trilk-last-board", id!);
        setRoomId(id!);
      })().catch((e) => setError(e.message));
    }
  }, [loginName]);
  function resetForGeneration() {
    interruptEditor("Доску очистили. Текст сохранён в черновиках.");
    resetHistory();
    drag.current = null;
    active.current = null;
    setSelected(null);
    setEdit(null);
    resetConstruction();
    shapes.current?.cancel();
    bridge.current?.ink.clear();
    cancelImages();
  }
  const callbacks = useLatest({
    projectScene,
    refresh,
    trimHistory,
    restoreDrafts,
    updateLimit,
    resetForGeneration,
    available,
  });
  const shapeActions = useLatest({
    convert: (strokes: BoardItem[], shape: BoardItem) => {
      if (
        !strokes.every((i) => {
          const live = buffer.current.visible.get(i.id);
          return live && !live.fading && live.commit === i.commit;
        })
      )
        return;
      replaceAtomically(
        [shape],
        strokes.map((i) => i.id),
        true,
      );
    },
  });
  useEffect(() => {
    const queue = new ShapeRecognitionQueue((strokes, shape) => shapeActions.current.convert(strokes, shape));
    shapes.current = queue;
    queue.configure(autoShapes);
    return () => queue.cancel();
  }, [autoShapes, roomId, shapeActions]);
  useEffect(() => {
    if (!roomId) return;
    const controller = new AbortController();
    writerRef.current = controller;
    let restored = false;
    let negotiation = Promise.resolve();
    const rtc = new RealtimeInk(
      client.current,
      (s) => session.signal(s),
      () => {
        rtc.ink.acknowledge(itemsRef.current);
        liveDirtyRef.current = true;
        if (liveRef.current)
          liveRef.current.dataset.receivedInk = String(Number(liveRef.current.dataset.receivedInk || 0) + 1);
      },
      (id, x, y) => {
        cursors.move(id, x, y);
      },
      (peers, rtt, delivery) => setRealtimeStatus({ peers, rtt, delivery }),
      (revision) => session.now(revision),
    );
    bridge.current = rtc;
    rtc.onDrag = (peer, packet) => {
      if (previews.update(peer, packet, cursor.current, generation.current)) projectionPending.current = true;
    };
    const session = startRoomSession({
      room: roomId,
      state: () => ({
        cursor: cursor.current,
        generation: generation.current,
        client: client.current,
        name: nameRef.current,
        x: position.current?.[0],
        y: position.current?.[1],
        color: BLUE,
        signal_cursor: signalCursor.current,
        draftTicket: restored ? undefined : readTicket(roomId),
      }),
      users: () => ({
        count: remote.current.length,
        linking: remote.current.some((p) => !rtc.isConnected(p.id)),
      }),
      expired: () => {
        controller.abort();
        rtc.dispose();
        window.dispatchEvent(new Event("board-auth-required"));
      },
      missing: () => setError("Доска не найдена. Проверьте ссылку или создайте новую."),
      status: (ok) => {
        setConnected(ok);
        if (ok) setError("");
      },
      reset: invalidate,
      async receive(d) {
        clockOffset.current = d.time - Date.now();
        if (restored) return;
        await callbacks.current.restoreDrafts(d, controller.signal);
        if (!controller.signal.aborted) restored = true;
      },
      capture() {
        const epoch = reloadEpoch.current,
          snapPending = new Set(pending.current.keys()),
          snapSerial = serial.current;
        return (d) => {
          if (controller.signal.aborted || epoch !== reloadEpoch.current) return false;
          const next = d.room;
          if (next.id !== roomId || !Number.isSafeInteger(next.revision)) return false;
          if (generation.current !== null && generation.current !== next.generation) {
            callbacks.current.resetForGeneration();
            if (!d.full) {
              setReady(false);
              return false;
            }
          }
          const updates = d.patch
            ? documentState.current.expand(d.patch, cursor.current, next.revision, next.generation)
            : d.items;
          if (!updates) return false;
          setReserveUnits(next.reserve_units ?? 0);
          generation.current = next.generation;
          rtc.ink.setDocument(next.generation, next.revision);
          if (restored && !pending.current.has("*")) setReady(true);
          const safe = (id: string) =>
            callbacks.current.available(id) &&
            !snapPending.has("*") &&
            !snapPending.has(id) &&
            (edits.current.get(id) || 0) <= snapSerial &&
            (edits.current.get("*") || 0) <= snapSerial;
          const removedIds = new Set<string>();
          for (const item of updates)
            if (!item.deleted) lastBirth.current = Math.max(lastBirth.current, item.created ?? 0);
          const changed = documentState.current.merge(
            itemsRef.current,
            updates,
            d.full,
            safe,
            (id, previous) => {
              rtc.ink.remove(id);
              if (previous) removedIds.add(id);
            },
          );
          for (const [id, n] of edits.current)
            if (n <= snapSerial && !pending.current.has(id)) edits.current.delete(id);
          rtc.ink.acknowledge(itemsRef.current);
          cursor.current = next.revision;
          if (!pending.current.has("title") && !snapPending.has("title")) setTitle(next.title);
          if (!settingsPending.current && !snapPending.has("*"))
            callbacks.current.updateLimit(next.ink_limit);
          const expired = previews.prune(cursor.current, generation.current);
          if (changed) {
            callbacks.current.trimHistory(removedIds);
            callbacks.current.refresh();
            if (!d.full)
              for (const commit of new Set(updates.map((i) => (i.deleted ? undefined : i.commit))))
                measureFrame(commit, next.revision);
          } else if (expired) callbacks.current.projectScene();
          return true;
        };
      },
      presence(d) {
        const peers = d.people.filter((p) => p.id !== client.current);
        remote.current = peers;
        cursors.sync(peers);
        setPeople((old) =>
          old.length === peers.length &&
          old.every((p, i) => p.id === peers[i].id && p.name === peers[i].name && p.color === peers[i].color)
            ? old
            : peers,
        );
        rtc.syncPeers(peers.map((p) => p.id));
        for (const signal of d.signals ?? []) {
          if (signal.seq <= signalCursor.current) continue;
          signalCursor.current = signal.seq;
          negotiation = negotiation
            .then(() => rtc.receiveSignal(signal.sender, signal.payload))
            .catch(() => {});
        }
      },
    });
    syncNow.current = session.now;
    return () => {
      controller.abort();
      session.dispose();
      rtc.dispose();
      bridge.current = null;
      signalCursor.current = 0;
      cursors.clear();
    };
  }, [roomId, callbacks, nameRef, cursors, previews, edits, pending, serial, writerRef]);
  function removeMany(roots: string[], record = true) {
    shapes.current?.cancel();
    const ids = dependentIds(roots, itemsRef.current),
      changes: Change[] = [];
    for (const id of ids) {
      const before = itemsRef.current.get(id);
      if (!before || before.fading) continue;
      changes.push({ before, after: null });
      if (!record) itemsRef.current.delete(id);
    }
    if (record) commitGroup(changes, true);
    else refresh();
    setSelected(null);
    return changes;
  }
  function remove(item: BoardItem) {
    removeMany([item.id]);
  }
  function removeSelected() {
    removeMany(selectedItems().map((i) => i.id));
  }
  function undo() {
    shapes.current?.cancel();
    if (
      current.current.tool === "geometry" &&
      (current.current.geoDraft.length || current.current.geoSource || current.current.geoParents.length)
    ) {
      undoConstruction();
      return;
    }
    replay("before");
  }
  function redo() {
    shapes.current?.cancel();
    replay("after");
  }
  const actions = useLatest({ undo, redo, removeSelected, restoreDrag, resetConstruction });
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.keyCode === 229 ||
        (e.target instanceof Element &&
          e.target.closest(
            "input,select,textarea,.inline-editor,[contenteditable]:not([contenteditable=false]),[role=dialog]",
          ))
      )
        return;
      if (e.code === "Space") {
        e.preventDefault();
        space.current = true;
        surfaceRef.current?.classList.add("is-panning");
      }
      const letter = letterKey(e);
      const historyAction = historyShortcut(e);
      if (historyAction) {
        e.preventDefault();
        actions.current[historyAction]();
        return;
      }
      if ((e.key === "Delete" || e.key === "Backspace") && selectedIds.length) {
        e.preventDefault();
        actions.current.removeSelected();
      }
      if (e.key === "Escape") {
        shapes.current?.cancel();
        actions.current.restoreDrag();
        setSelected(null);
        setEdit(null);
        actions.current.resetConstruction();
        active.current = null;
        drag.current = null;
        liveDirtyRef.current = true;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const keys: Record<string, Tool> = {
        v: "select",
        h: "hand",
        p: "pen",
        m: "marker",
        d: "select",
        b: "fill",
        e: "eraser",
        n: "note",
        t: "text",
        r: "rect",
        o: "ellipse",
        l: "arrow",
        g: "geometry",
      };
      if (keys[letter]) {
        const next = keys[letter];
        setTool(next);
        if (next === "fill") {
          setShowFill(true);
          setSelected(null);
        }
        actions.current.resetConstruction();
        active.current = null;
        liveDirtyRef.current = true;
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.code === "Space") {
        space.current = false;
        surfaceRef.current?.classList.remove("is-panning");
      }
    };
    const blur = () => {
      space.current = false;
      surfaceRef.current?.classList.remove("is-panning");
    };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", blur);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", blur);
    };
  }, [selectedIds, actions]);
  useEffect(() => {
    const fn = (e: BeforeUnloadEvent) => {
      if (pendingCount || uploadCount || drag.current || current.current.edit) {
        e.preventDefault();
        e.returnValue = "";
      }
    };
    window.addEventListener("beforeunload", fn);
    return () => window.removeEventListener("beforeunload", fn);
  }, [pendingCount, uploadCount, current]);
  useEffect(() => {
    const renderer = new InkRenderer();
    let frame = 0,
      remoteGeneration = 0;
    const canvasLivePoints = (n: number) => {
      if (liveRef.current) liveRef.current.dataset.remotePoints = String(n);
    };
    const render = () => {
      const s = current.current;
      if (previews.prune(cursor.current, generation.current) || projectionPending.current)
        callbacks.current.projectScene();
      bridge.current?.tick(performance.now(), active.current?.kind === "stroke" ? null : position.current);
      const streamed = bridge.current?.ink.values() || [];
      if (bridge.current && bridge.current.ink.generation !== remoteGeneration) {
        remoteGeneration = bridge.current.ink.generation;
        callbacks.current.refresh();
      }
      function context(canvas: HTMLCanvasElement) {
        const dpr = Math.min(devicePixelRatio || 1, 2),
          w = innerWidth,
          h = innerHeight;
        if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
          canvas.width = Math.round(w * dpr);
          canvas.height = Math.round(h * dpr);
        }
        const c = canvas.getContext("2d", { desynchronized: true })!;
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        c.clearRect(0, 0, w, h);
        c.translate(s.view.x, s.view.y);
        c.scale(s.view.z, s.view.z);
        return c;
      }
      if (dirty.current) {
        if (baseRef.current)
          renderer.render(
            baseRef.current,
            s.view,
            projected.current.values(),
            (id) => !!bridge.current?.ink.has(id),
            s.palette.surface,
          );
        dirty.current = false;
      }
      if (liveDirtyRef.current && liveRef.current) {
        const c = context(liveRef.current);
        let points = 0;
        for (const i of streamed)
          if (!buffer.current.hidden.has(i.id)) {
            drawStroke(c, displayItem(i, s.palette.surface), 1, s.palette.surface.dark);
            points += i.points?.length || 0;
          }
        canvasLivePoints(points);
        const i = active.current && displayItem(active.current, s.palette.surface);
        if (i?.kind === "geometry")
          drawGeometry(
            c,
            i,
            itemsRef.current,
            {
              x: -s.view.x / s.view.z,
              y: -s.view.y / s.view.z,
              w: innerWidth / s.view.z,
              h: innerHeight / s.view.z,
            },
            s.palette.surface.canvas,
          );
        else if (i?.kind === "stroke") drawStroke(c, i, 1, s.palette.surface.dark);
        else if (i) {
          c.strokeStyle = i.color;
          c.lineWidth = i.size;
          c.setLineDash([5 / s.view.z, 4 / s.view.z]);
          c.beginPath();
          if (i.kind === "ellipse")
            c.ellipse(
              i.x + (i.w || 0) / 2,
              i.y + (i.h || 0) / 2,
              Math.abs((i.w || 0) / 2),
              Math.abs((i.h || 0) / 2),
              0,
              0,
              Math.PI * 2,
            );
          else if (i.kind === "arrow") {
            c.moveTo(i.x, i.y);
            c.lineTo(i.x + (i.w || 0), i.y + (i.h || 0));
          } else c.rect(i.x, i.y, i.w || 0, i.h || 0);
          c.stroke();
        }
        if (
          s.tool === "geometry" &&
          ["triangle", "polygon", "chord", "angle", "angle-bisector"].includes(s.geoTool) &&
          s.geoDraft.length
        ) {
          const pts = [
            ...s.geoDraft,
            ...(position.current ? [[position.current[0], position.current[1]] as XY] : []),
          ];
          c.strokeStyle = s.palette.accent;
          c.lineWidth = 1.5 / s.view.z;
          c.setLineDash([5 / s.view.z, 4 / s.view.z]);
          c.beginPath();
          pts.forEach((p, n) => (n ? c.lineTo(p[0], p[1]) : c.moveTo(p[0], p[1])));
          if (s.geoTool === "triangle" && pts.length === 3) c.closePath();
          c.stroke();
          c.setLineDash([]);
          for (const [index, p] of s.geoDraft.entries()) {
            c.beginPath();
            c.arc(p[0], p[1], 4 / s.view.z, 0, Math.PI * 2);
            c.fillStyle = s.palette.accent;
            c.fill();
            if (s.geoTool === "triangle") {
              c.font = `600 ${13 / s.view.z}px sans-serif`;
              c.lineWidth = 3 / s.view.z;
              c.strokeStyle = s.palette.surface.canvas;
              const x = p[0] + 8 / s.view.z,
                y = p[1] - 8 / s.view.z;
              c.strokeText("ABC"[index], x, y);
              c.fillText("ABC"[index], x, y);
            }
          }
        }
        const d = drag.current;
        if (d?.type === "marquee") {
          const p = d.end || d.start,
            r = selectionRect([d.start[0], d.start[1]], [p[0], p[1]]);
          c.save();
          c.fillStyle = s.palette.accent + "18";
          c.strokeStyle = s.palette.accent;
          c.lineWidth = 1 / s.view.z;
          c.setLineDash([5 / s.view.z, 4 / s.view.z]);
          c.fillRect(r.x, r.y, r.w, r.h);
          c.strokeRect(r.x, r.y, r.w, r.h);
          c.restore();
        }
        liveDirtyRef.current = false;
      }
      frame = requestAnimationFrame(render);
    };
    frame = requestAnimationFrame(render);
    return () => cancelAnimationFrame(frame);
  }, [callbacks, current, previews]);
  function openTextEditor(item: BoardItem, isNew = false) {
    setSelected(null);
    setEdit({ item, isNew });
  }
  const doubleClick = useBoardGestures({
    surfaceRef,
    camera,
    commands,
    construction,
    drag,
    active,
    position,
    space,
    liveDirty: liveDirtyRef,
    projectionPending,
    itemsRef,
    buffer,
    bridge,
    cursor,
    generation,
    shapes,
    enabled: !!roomId && ready && !edit,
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
  });
  async function newBoard() {
    try {
      const r = await createRoom();
      if (!r.ok) throw Error();
      const { id } = (await r.json()) as { id: string };
      store("trilk-last-board", id);
      location.assign(new URL(`/?board=${id}`, location.origin).href);
    } catch {
      notify("Не удалось создать доску. Проверьте соединение.");
    }
  }
  async function lockBoard() {
    if (
      (pendingCount || uploadCount || unsent.length) &&
      !confirm(
        currentLanguage() === "en"
          ? "Signing out may discard your unsent changes. Sign out anyway?"
          : "Есть неотправленные изменения. При выходе они могут быть потеряны. Закрыть доступ?",
      )
    )
      return;
    try {
      const response = await fetch("/api/access", { method: "DELETE" });
      if (!response.ok) throw Error();
      clearTickets();
      bridge.current?.dispose();
      window.dispatchEvent(new Event("board-auth-required"));
    } catch {
      notify("Не удалось закрыть доступ. Попробуйте ещё раз.");
    }
  }
  // A collaborator can save a change while the confirmation dialog is open.
  const clearRevision = useRef<number | null>(null);
  function prepareClear() {
    clearRevision.current = cursor.current;
  }
  function clear() {
    const expectedRevision = clearRevision.current;
    clearRevision.current = null;
    if (expectedRevision !== cursor.current) {
      notify("Доска изменилась. Проверьте новые записи перед очисткой.");
      return;
    }
    if (!ready || pending.current.size || pendingCount || cursor.current < 0 || uploadCount || drag.current) {
      notify("Дождитесь завершения синхронизации перед очисткой");
      return;
    }
    shapes.current?.cancel();
    cancelImages();
    atomicPending.current++;
    setReady(false);
    enqueue({ op: "clear", expectedRevision }, "*", undefined, (ok) => {
      atomicPending.current--;
      if (ok) {
        bridge.current?.ink.clear();
        itemsRef.current.clear();
        refresh();
        resetHistory();
        setSelected(null);
      }
      // Input is enabled by the next snapshot, after the new generation is known.
      invalidate();
    });
  }
  function rename(value: string, previous = title) {
    if (!ready || value === previous) return;
    setTitle(value);
    enqueue({ op: "title", title: value, previous }, "title");
  }
  function changeName(input: string) {
    const value = participantName(input);
    setName(value);
    store("trilk-name", value);
  }
  function settings(l: number, previous = limit, restoreReserve = false) {
    if (!ready || (l === previous && !restoreReserve)) return;
    settingsPending.current++;
    updateLimit(l);
    enqueue(
      { op: "settings", limit: l, previous, restoreReserve: restoreReserve || undefined },
      "*",
      undefined,
      () => {
        settingsPending.current--;
      },
    );
  }
  function exportPNG() {
    return exportBoardPNG(buffer.current.visible, roomId, title, notify);
  }
  return {
    ready,
    shortcuts,
    saveError,
    unsentCount: unsent.length,
    unsent,
    trackDraft,
    discardDraft,
    exportDrafts,
    dismissSaveError,
    autoShapes,
    toggleAutoShapes,
    toggleShapePreference,
    geoParents,
    geoMarks,
    setGeoMarks,
    lockBoard,
    calligraphy,
    toggleCalligraphy,
    roomId,
    title,
    tool,
    uploadCount,
    insertImages,
    dropImages,
    setTool,
    geoTool,
    chooseGeometry,
    triangleError,
    geoSource,
    geoDraft,
    resetConstruction,
    geoColor,
    setGeoColor,
    geoWidth,
    setGeoWidth,
    pen,
    marker,
    fillColor,
    setFillColor,
    fillOpacity,
    showFill,
    setShowFill,
    setFillOpacity,
    realtimeStatus,
    view,
    dimensions,
    items,
    scene,
    worldScene,
    inkCount,
    reserveUnits,
    setSelected,
    selectedItems: selectedIds.flatMap((id) => editable.get(id) ?? []),
    removeSelected,
    clearSelection: () => setSelected(null),
    chosen: selected ? editable.get(selected) : null,
    people,
    cursors,
    connected,
    pendingCount,
    limit,
    name,
    toast,
    error,
    grid,
    setGrid,
    constructionHints,
    setConstructionHints,
    edit,
    setEdit,
    openTextEditor,
    panForText,
    baseRef,
    liveRef,
    appearanceSurface: palette.surface,
    surfaceRef,
    doubleClick,
    save,
    remove,
    undo,
    redo,
    canUndo: !history.busy && (history.undo || geoDraft.length > 0 || !!geoSource || geoParents.length > 0),
    canRedo: !history.busy && history.redo,
    zoom,
    fit,
    newBoard,
    prepareClear,
    clear,
    rename,
    changeName,
    settings,
    exportPNG,
    notify,
  };
}
export type BoardController = Omit<ReturnType<typeof useBoard>, "surfaceRef" | "baseRef" | "liveRef">;
