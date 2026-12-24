import type { BoardItem } from "./board";
import type { DragPreview } from "./realtime";

/** A drag preview is a short-lived projection. Never mutate confirmed or local objects. */
export class DragLayer {
  private byPeer = new Map<string, { packet: DragPreview; until: number }>();

  update(peer: string, packet: DragPreview, cursor: number, generation: number | null, now = Date.now()) {
    if (packet.base !== cursor || packet.generation !== generation) return false;
    if (!packet.ids.length) return this.byPeer.delete(peer);
    this.byPeer.set(peer, { packet, until: now + 450 });
    return true;
  }

  prune(cursor: number, generation: number | null, now = Date.now()) {
    let changed = false;
    for (const [peer, { packet, until }] of this.byPeer) {
      if (until <= now || packet.base !== cursor || packet.generation !== generation) {
        this.byPeer.delete(peer);
        changed = true;
      }
    }
    return changed;
  }

  project(items: Map<string, BoardItem>, available: (id: string) => boolean) {
    if (!this.byPeer.size) return items;
    const result = new Map(items);
    for (const { packet } of this.byPeer.values()) {
      if (!packet.ids.every((id) => items.has(id) && available(id))) continue;
      for (const id of packet.ids) {
        const item = items.get(id)!;
        result.set(id, { ...item, x: item.x + packet.dx, y: item.y + packet.dy });
      }
    }
    return result;
  }
}

// Strokes are drawn on canvas. Preserve map identity for the DOM/SVG layer
// when a new projection only changes ink. Object order controls stacking.
export function projectWorld(scene: ReadonlyMap<string, BoardItem>, previous?: Map<string, BoardItem>) {
  if (previous) {
    const old = previous.values();
    let same = true;
    for (const item of scene.values()) {
      if (item.kind !== "stroke" && old.next().value !== item) {
        same = false;
        break;
      }
    }
    if (same && old.next().done) return previous;
  }
  const next = new Map<string, BoardItem>();
  for (const item of scene.values()) if (item.kind !== "stroke") next.set(item.id, item);
  return next;
}
