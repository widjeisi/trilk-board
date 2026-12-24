import type { BoardItem } from "./board";
import { geometryDependencies } from "./geometry.ts";

export const MIN_INK_LIMIT = 2000;
export const MAX_INK_LIMIT = 100_000;
export const DEFAULT_INK_LIMIT = 40_000;
export const MAX_BOARD_ITEMS = 800;
export const RESERVE_LIMIT = 3_000;
export const OBJECT_UNITS = 50;

// Live = 0, permanent tombstone = 1, hidden reserve = 2. Sync transmits
// both hidden states as a deletion, but only tombstones expire with time.
export const RESERVED = 2;

export function inkCreated(value: unknown, now: number) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 && value <= now + 300000
    ? value
    : now;
}

export function bufferUnits(item: BoardItem) {
  if (item.kind === "stroke") return item.points?.length || 1;
  if (item.kind === "note" || item.kind === "text") return Math.max(1, Array.from(item.text ?? "").length);
  return OBJECT_UNITS;
}

// Old rooms only have a cached point count for strokes. Read their weights
// without rewriting documents, and cache the actual cost on the next save.
export const unitsSQL =
  `CASE WHEN points>0 THEN points
  WHEN kind IN ('text','note') THEN max(1,coalesce(length(json_extract(payload,'$.text')),0))
  ELSE ` +
  OBJECT_UNITS +
  " END";

export type BufferEntry = {
  id: string;
  points: number;
  created: number;
  parents?: string[];
  reservedAt?: number;
};

export function bufferEntry(item: BoardItem): BufferEntry {
  return {
    id: item.id,
    points: bufferUnits(item),
    created: item.created ?? Number.MAX_SAFE_INTEGER,
    parents: item.geometry ? geometryDependencies(item.geometry) : undefined,
  };
}

// Map order is insertion order. Remove dependent constructions with their
// source and count them immediately, so no unrelated items are evicted twice.
export function oldestToRemove(entries: BufferEntry[], limit: number) {
  let total = entries.reduce((sum, item) => sum + item.points, 0);
  if (total <= limit && entries.length <= MAX_BOARD_ITEMS) return [];
  const children = new Map<string, BufferEntry[]>();
  for (const item of entries)
    for (const id of item.parents ?? []) {
      const list = children.get(id) ?? [];
      list.push(item);
      children.set(id, list);
    }
  const removed = new Set<string>();
  const ordered = [...entries].sort((a, b) => a.created - b.created);
  for (const item of ordered) {
    const count = entries.length - removed.size;
    if (count <= 1 || (total <= limit && count <= MAX_BOARD_ITEMS)) break;
    if (removed.has(item.id)) continue;
    const queue = [item];
    for (const node of queue) {
      if (removed.has(node.id)) continue;
      removed.add(node.id);
      total -= node.points;
      const linked = children.get(node.id);
      if (linked) queue.push(...linked);
    }
  }
  return [...removed];
}

export function planBuffer(
  entries: BufferEntry[],
  limit: number,
  restoreRequested: boolean,
  revision: number,
) {
  const hidden = new Set(
    oldestToRemove(
      entries.filter((e) => e.reservedAt === undefined),
      limit,
    ),
  );
  const live = new Set<string>();
  const reserve = new Map<string, BufferEntry>();
  let used = 0;
  for (const item of entries) {
    if (hidden.has(item.id)) reserve.set(item.id, { ...item, reservedAt: revision });
    else if (item.reservedAt !== undefined) reserve.set(item.id, item);
    else {
      live.add(item.id);
      used += item.points;
    }
  }
  const restore: string[] = [],
    purge: string[] = [];
  // Prefer the last objects displaced. Within a batch restore newest first.
  const newest = [...reserve.values()]
    .sort((a, b) => a.reservedAt! - b.reservedAt! || a.created - b.created)
    .reverse();
  if (restoreRequested)
    for (const item of newest) {
      if (live.has(item.id)) continue;
      const group = new Set([item.id]);
      let cost = 0;
      for (const key of group) {
        const current = reserve.get(key);
        if (!current) {
          cost = Infinity;
          break;
        }
        cost += current.points;
        for (const parent of current.parents ?? []) if (!live.has(parent)) group.add(parent);
      }
      if (used + cost > limit || live.size + group.size > MAX_BOARD_ITEMS) continue;
      for (const id of group) {
        live.add(id);
        reserve.delete(id);
        restore.push(id);
      }
      used += cost;
    }
  // An indivisible item larger than the reserve cannot be stored. Do not
  // flush the rest of the reserve to make room for an impossible insertion.
  let held = 0;
  for (const item of newest) {
    if (!reserve.has(item.id)) continue;
    if (item.points <= RESERVE_LIMIT) held += item.points;
    if (item.points > RESERVE_LIMIT || held > RESERVE_LIMIT) {
      reserve.delete(item.id);
      purge.push(item.id);
    }
  }
  // A permanently erased source must not leave an unrestorable construction.
  let changed = true;
  while (changed) {
    changed = false;
    for (const item of reserve.values()) {
      if (!item.parents?.some((id) => !live.has(id) && !reserve.has(id))) continue;
      reserve.delete(item.id);
      purge.push(item.id);
      changed = true;
    }
  }
  return { hide: [...hidden].filter((id) => reserve.has(id)), restore, purge };
}
