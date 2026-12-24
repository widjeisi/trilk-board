import { useEffect, useRef, useState, type RefObject } from "react";
import type { BoardItem, Point } from "@/lib/board";
import { bounds } from "@/lib/selection";
import { useLatest } from "./use-latest";

export type View = { x: number; y: number; z: number };

type Options = {
  surfaceRef: RefObject<HTMLDivElement | null>;
  buffer: RefObject<{ visible: Map<string, BoardItem> }>;
  itemsRef: RefObject<Map<string, BoardItem>>;
  connected: boolean;
};

export function useBoardCamera({ surfaceRef, buffer, itemsRef, connected }: Options) {
  const [view, setView] = useState<View>({ x: 0, y: 0, z: 1 });
  const [dimensions, setDimensions] = useState({ w: 1440, h: 900 });
  const latestView = useLatest(view);
  useEffect(() => {
    const resize = () => setDimensions({ w: innerWidth, h: innerHeight });
    resize();
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const world = (e: { clientX: number; clientY: number }): Point => [
    (e.clientX - latestView.current.x) / latestView.current.z,
    (e.clientY - latestView.current.y) / latestView.current.z,
    0.5,
  ];
  function zoom(z: number, cx = dimensions.w / 2, cy = dimensions.h / 2) {
    const v = latestView.current;
    z = Math.max(0.15, Math.min(3, z));
    setView({ x: cx - ((cx - v.x) / v.z) * z, y: cy - ((cy - v.y) / v.z) * z, z });
  }
  const zoomRef = useLatest(zoom);
  useEffect(() => {
    const node = surfaceRef.current;
    if (!node) return;
    const board = node.parentElement ?? node;
    const wheel = (e: WheelEvent) => {
      // A trackpad pinch is a Ctrl+wheel event in Chromium. Let ordinary
      // scrolling reach panels, but never magnify the UI with the canvas.
      const zooming = e.ctrlKey || e.metaKey;
      const onCanvas = node.contains(e.target as Node);
      if (!zooming && !onCanvas) return;
      if (e.cancelable) e.preventDefault();
      if (!onCanvas) return;
      const scale = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
      if (zooming)
        zoomRef.current(latestView.current.z * Math.exp(-e.deltaY * scale * 0.008), e.clientX, e.clientY);
      else setView((v) => ({ ...v, x: v.x - e.deltaX * scale, y: v.y - e.deltaY * scale }));
    };
    board.addEventListener("wheel", wheel, { passive: false });
    return () => board.removeEventListener("wheel", wheel);
  }, [zoomRef, latestView, surfaceRef]);
  function fit() {
    const all = [...buffer.current.visible.values()];
    if (!all.length) {
      setView({ x: 0, y: 0, z: 1 });
      return;
    }
    const bb = all.map((i) => bounds(i, itemsRef.current)),
      x = Math.min(...bb.map((b) => b.x)),
      y = Math.min(...bb.map((b) => b.y)),
      w = Math.max(...bb.map((b) => b.x + b.w)) - x,
      h = Math.max(...bb.map((b) => b.y + b.h)) - y,
      z = Math.max(0.15, Math.min(1.3, (dimensions.w - 220) / (w + 80), (dimensions.h - 220) / (h + 80)));
    setView({ x: (dimensions.w - w * z) / 2 - x * z, y: 100 + (dimensions.h - 200 - h * z) / 2 - y * z, z });
  }
  const framed = useRef(false),
    fitRef = useLatest(fit);
  useEffect(() => {
    if (connected && !framed.current) {
      framed.current = true;
      fitRef.current();
    }
  }, [connected, fitRef]);
  function panForText(dx: number, dy: number) {
    setView((v) => ({ ...v, x: v.x + dx, y: v.y + dy }));
  }
  return { view, dimensions, world, setView, zoom, fit, panForText };
}
