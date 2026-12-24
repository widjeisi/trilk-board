import { displayItem, defaultPalette } from "./appearance.ts";
import { drawStroke, type BoardItem } from "./board.ts";
import { bounds } from "./selection.ts";

type Camera = { x: number; y: number; z: number };
type Area = { left: number; right: number; top: number; bottom: number };
function area(item: BoardItem, view: Camera, dpr: number): Area {
  const b = bounds(item);
  const margin = ((item.size / 2) * view.z + 3) * dpr;
  const left = (b.x * view.z + view.x) * dpr,
    top = (b.y * view.z + view.y) * dpr;
  return {
    left: Math.floor(left - margin),
    top: Math.floor(top - margin),
    right: Math.ceil(left + b.w * view.z * dpr + margin),
    bottom: Math.ceil(top + b.h * view.z * dpr + margin),
  };
}

// Clip in device pixels so redraws of translucent ink never darken a seam.
export class InkRenderer {
  private last = new Map<string, BoardItem>();
  private camera = "";
  render(
    canvas: HTMLCanvasElement,
    view: Camera,
    items: Iterable<BoardItem>,
    hidden: (id: string) => boolean,
    surface = defaultPalette.surface,
  ) {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    const w = Math.round(innerWidth * dpr),
      h = Math.round(innerHeight * dpr);
    const camera = [view.x, view.y, view.z, dpr, w, h, surface.id].join(",");
    const full = this.camera !== camera || canvas.width !== w || canvas.height !== h;
    const next = new Map<string, BoardItem>();
    const region: Area = full
      ? { left: 0, right: w, top: 0, bottom: h }
      : { left: w, right: 0, top: h, bottom: 0 };
    const include = (item: BoardItem) => {
      const b = area(item, view, dpr);
      region.left = Math.min(region.left, b.left);
      region.right = Math.max(region.right, b.right);
      region.top = Math.min(region.top, b.top);
      region.bottom = Math.max(region.bottom, b.bottom);
    };
    for (const item of items)
      if (item.kind === "stroke" && !hidden(item.id)) {
        next.set(item.id, item);
        if (!full && this.last.get(item.id) !== item) include(item);
      }
    if (!full) for (const [id, old] of this.last) if (next.get(id) !== old) include(old);
    this.last = next;
    this.camera = camera;
    const left = Math.max(region.left, 0),
      right = Math.min(region.right, w);
    const top = Math.max(region.top, 0),
      bottom = Math.min(region.bottom, h);
    if (right <= left || bottom <= top) return;
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
    const c = canvas.getContext("2d", { desynchronized: true })!;
    c.save();
    try {
      c.resetTransform();
      c.beginPath();
      c.rect(left, top, right - left, bottom - top);
      c.clip();
      c.clearRect(left, top, right - left, bottom - top);
      c.setTransform(dpr * view.z, 0, 0, dpr * view.z, dpr * view.x, dpr * view.y);
      for (const item of next.values()) {
        const b = area(item, view, dpr);
        if (b.left < right && b.right > left && b.top < bottom && b.bottom > top)
          drawStroke(c, displayItem(item, surface), 1, surface.dark);
      }
    } finally {
      c.restore();
    }
  }
}
