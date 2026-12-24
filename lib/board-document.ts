import type { MotionPatch } from "./board-wire.ts";
import type { BoardItem } from "./board";
import type { ExpectedItem } from "./board-command";

export type Change = {
  before: BoardItem | null;
  after: BoardItem | null;
  movement?: [number, number];
};
export type RemoteItem = (BoardItem & { deleted: 0 }) | { id: string; version: number; deleted: 1 };
export function expectItem(id: string, item: BoardItem | null): ExpectedItem {
  if (!item) return { id, exists: false };
  // A queued local edit already has its commit but may not have a server revision yet.
  return item.commit
    ? { id, exists: true, commit: item.commit }
    : { id, exists: true, version: item.version };
}

function sameState(a: BoardItem | null, b: BoardItem | null) {
  if (!a || !b) return a === b;
  return a.id === b.id && a.commit === b.commit && (!!a.commit || a.version === b.version);
}

export function canReplay(
  group: Change[],
  target: "before" | "after",
  items: ReadonlyMap<string, BoardItem>,
) {
  return group.every((change) => {
    const id = (change.before || change.after)!.id;
    const current = items.get(id) ?? null;
    return !current?.fading && sameState(change[target === "before" ? "after" : "before"], current);
  });
}

// After undo/redo a restored object has a fresh commit. Keep adjacent history
// entries pointing to this same state without accepting unrelated remote edits.
export function reconnectHistory(stacks: Change[][][], old: BoardItem, restored: BoardItem) {
  for (const stack of stacks)
    for (const group of stack)
      for (const change of group) {
        if (sameState(change.before, old)) change.before = restored;
        if (sameState(change.after, old)) change.after = restored;
      }
}

// Match the coordinate limits enforced by the server for moves and their results.
const validCoordinate = (n: number) => Number.isFinite(n) && Math.abs(n) < 1e7;

// Server state is independent of optimistic writes and the current drag.
// A blocked key stays in the reconciliation set even when the cursor advances.
export class BoardDocument {
  private confirmed = new Map<string, BoardItem>();
  private reconcile = new Set<string>();

  // Always apply moves to the last confirmed state, never to the optimistic drag.
  // Build a temporary map so a bad base, partial log or missing item applies nothing.
  expand(patch: MotionPatch, cursor: number, revision: number, generation: number): RemoteItem[] | null {
    if (
      !patch ||
      patch.base !== cursor ||
      patch.generation !== generation ||
      !Array.isArray(patch.moves) ||
      !patch.moves.length ||
      cursor + patch.moves.length !== revision
    )
      return null;
    const staged = new Map<string, BoardItem & { deleted: 0 }>();
    for (const move of patch.moves) {
      if (
        !move ||
        !validCoordinate(move.dx) ||
        !validCoordinate(move.dy) ||
        typeof move.operationId !== "string" ||
        !/^[\w-]{1,80}$/.test(move.operationId) ||
        !Array.isArray(move.ids) ||
        !move.ids.length ||
        new Set(move.ids).size !== move.ids.length
      )
        return null;
      cursor++;
      for (const id of move.ids) {
        const old = staged.get(id) ?? this.confirmed.get(id);
        if (!old || old.fading) return null;
        const x = old.x + move.dx, y = old.y + move.dy;
        if (!validCoordinate(x) || !validCoordinate(y)) return null;
        staged.set(id, {
          ...old,
          x,
          y,
          version: cursor,
          commit: move.operationId,
          deleted: 0,
        });
      }
    }
    return [...staged.values()];
  }

  merge(
    items: Map<string, BoardItem>,
    updates: RemoteItem[],
    full: boolean,
    available: (id: string) => boolean,
    onRemove: (id: string, previous?: BoardItem) => void,
  ) {
    if (full) {
      this.confirmed.clear();
      for (const id of items.keys()) this.reconcile.add(id);
    }
    for (const item of updates) {
      if (item.deleted) this.confirmed.delete(item.id);
      else this.confirmed.set(item.id, item);
      this.reconcile.add(item.id);
    }
    let changed = false;
    for (const id of this.reconcile) {
      if (!available(id)) continue;
      const next = this.confirmed.get(id),
        prev = items.get(id);
      this.reconcile.delete(id);
      if (!next || next.fading) {
        this.confirmed.delete(id);
        if (items.delete(id)) changed = true;
        onRemove(id, prev);
      } else if (!prev || full || prev.version !== next.version || prev.commit !== next.commit) {
        items.set(id, next);
        changed = true;
      }
    }
    return changed;
  }
}

export function pollDelay(failures: number, urgent: boolean, people: number, linkingMs: number | null) {
  if (failures) return Math.min(10000, 250 * 2 ** Math.min(failures, 6)) + Math.random() * 250;
  if (urgent) return 0;
  if (linkingMs !== null) return linkingMs < 5000 ? 100 : 500;
  return people ? 1200 : 900;
}
