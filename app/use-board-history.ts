import { useRef, useState, type RefObject } from "react";
import type { BoardItem } from "@/lib/board";
import { canReplay, expectItem, reconnectHistory, type Change } from "@/lib/board-document";
import { completeStroke, encodeStroke } from "@/lib/stroke-codec";
import { bufferUnits } from "@/lib/ink-buffer";
import type { Command } from "@/lib/board-command";
import type { RealtimeInk } from "@/lib/realtime";
import type { useBoardWrites } from "./use-board-writes";

type Options = Pick<ReturnType<typeof useBoardWrites>, "enqueue" | "serial"> & {
  ready: boolean;
  itemsRef: RefObject<Map<string, BoardItem>>;
  clockOffset: RefObject<number>;
  lastBirth: RefObject<number>;
  cursor: RefObject<number>;
  generation: RefObject<number | null>;
  bridge: RefObject<RealtimeInk | null>;
  atomicPending: RefObject<number>;
  isDragging: () => boolean;
  getLimit: () => number;
  refresh: () => void;
  notify: (message: string) => void;
};

const uid = () => crypto.randomUUID();

// The same operations back normal edits, undo and redo. Keep history in sync
// with optimistic writes, their confirmations and edits made by other clients.
export function useBoardHistory({
  ready,
  itemsRef,
  clockOffset,
  lastBirth,
  cursor,
  generation,
  bridge,
  atomicPending,
  isDragging,
  getLimit,
  refresh,
  notify,
  enqueue,
  serial,
}: Options) {
  const [history, setHistory] = useState({ undo: false, redo: false, busy: false });
  const undoStack = useRef<Change[][]>([]),
    redoStack = useRef<Change[][]>([]);
  function updateHistory() {
    setHistory({
      undo: !!undoStack.current.length,
      redo: !!redoStack.current.length,
      busy: !!atomicPending.current,
    });
  }
  function resetHistory() {
    undoStack.current = [];
    redoStack.current = [];
    updateHistory();
  }
  function recordChanges(changes: Change[]) {
    if (!changes.length) return;
    undoStack.current.push(changes);
    redoStack.current = [];
    trimHistory();
  }
  function trimHistory(invalid = new Set<string>()) {
    const keep = (entries: Change[]) =>
      entries.every((entry) => !invalid.has(entry.before?.id || entry.after?.id || ""));
    undoStack.current = undoStack.current.filter(keep);
    redoStack.current = redoStack.current.filter(keep);
    let points = 0;
    undoStack.current = undoStack.current
      .reverse()
      .filter((h) => {
        points += h.reduce(
          (sum, e) => sum + (e.before ? bufferUnits(e.before) : 0) + (e.after ? bufferUnits(e.after) : 0),
          0,
        );
        return points <= getLimit() * 2;
      })
      .slice(0, 60)
      .reverse();
    updateHistory();
  }
  function save(item: BoardItem, before: BoardItem | null = null, record = true) {
    if (!ready) {
      notify("Подождите подключения к доске");
      return;
    }
    lastBirth.current = Math.max(lastBirth.current + 1, Math.round(Date.now() + clockOffset.current));
    item = { ...item, created: item.created ?? lastBirth.current, commit: uid(), version: undefined };
    let packed: ArrayBuffer | undefined;
    if (item.kind === "stroke") {
      item = { ...completeStroke(item, 0), pressure: false };
      packed = encodeStroke({
        ...item,
        previewBase: cursor.current,
        previewGeneration: generation.current ?? undefined,
      });
      bridge.current?.finish(item, packed);
    }
    itemsRef.current.set(item.id, item);
    refresh();
    enqueue(
      { op: "put", item, operationId: item.commit, expected: [expectItem(item.id, before)] },
      item.id,
      packed,
      (ok) => {
        if (!ok) {
          undoStack.current = undoStack.current.filter(
            (g) => !g.some((c) => c.after?.commit === item.commit),
          );
          updateHistory();
        }
      },
    );
    if (record) recordChanges([{ before, after: item }]);
    return item;
  }
  function replaceAtomically(upserts: BoardItem[], removeIds: string[], record = false) {
    const times = removeIds
      .map((id) => itemsRef.current.get(id)?.created)
      .filter((n): n is number => typeof n === "number");
    const born = times.length ? Math.min(...times) : Math.round(Date.now() + clockOffset.current);
    const changes: Change[] = upserts.map((item) => ({
      before: itemsRef.current.get(item.id) || null,
      after: { ...item, created: item.created ?? born },
    }));
    for (const id of removeIds) {
      const before = itemsRef.current.get(id);
      if (!before) return;
      changes.push({ before, after: null });
    }
    commitGroup(changes, record);
  }
  function commitGroup(
    changes: Change[],
    record: boolean,
    movement?: [number, number],
    replaying?: Change[],
    onConfirmed?: () => void,
  ) {
    if (!changes.length || !ready) return;
    const operationId = uid(),
      upserts: BoardItem[] = [],
      removeIds: string[] = [];
    const expected = changes.map(({ before, after }) => expectItem((before || after)!.id, before));
    const applied: Change[] = changes.map(({ before, after }) => {
      if (!after) {
        removeIds.push(before!.id);
        bridge.current?.ink.remove(before!.id);
        itemsRef.current.delete(before!.id);
        return { before, after: null };
      }
      const item = {
        ...after,
        commit: movement ? operationId : uid(),
        version: undefined,
        fading: undefined,
      };
      itemsRef.current.set(item.id, item);
      upserts.push(item);
      return { before, after: item };
    });
    if (movement) applied[0].movement = movement;
    const body: Command = movement
      ? { op: "move", operationId, dx: movement[0], dy: movement[1], expected }
      : { op: "batch", operationId, upserts, removeIds, expected, restore: !!replaying };
    refresh();
    if (record) recordChanges(applied);
    atomicPending.current++;
    updateHistory();
    enqueue(body, "*", undefined, (ok) => {
      atomicPending.current--;
      if (ok) {
        for (const id of removeIds) bridge.current?.cancel(id);
        onConfirmed?.();
        if (replaying)
          changes.forEach(({ after }, n) => {
            if (after) reconnectHistory([undoStack.current, redoStack.current], after, applied[n].after!);
          });
      } else {
        if (!replaying) {
          undoStack.current = undoStack.current.filter((g) => g !== applied);
          redoStack.current = redoStack.current.filter((g) => g !== applied);
        }
        for (const { before, after } of applied) {
          const id = (before || after)!.id,
            current = itemsRef.current.get(id);
          if (after ? current?.commit !== after.commit : !!current) continue;
          if (before) itemsRef.current.set(id, before);
          else itemsRef.current.delete(id);
        }
        refresh();
      }
      updateHistory();
    });
  }
  function replay(direction: "before" | "after") {
    const undoing = direction === "before",
      from = undoing ? undoStack : redoStack,
      to = undoing ? redoStack : undoStack;
    if (!ready || atomicPending.current || isDragging()) return;
    const group = from.current.at(-1);
    if (!group) return;
    if (!canReplay(group, direction, itemsRef.current)) {
      from.current.pop();
      updateHistory();
      notify("Объект уже изменён другим участником. Его правка сохранена.");
      return;
    }
    const revision = serial.current;
    const delta = group[0].movement;
    const movement: [number, number] | undefined = delta && undoing ? [-delta[0], -delta[1]] : delta;
    commitGroup(
      group.map((c) => ({ before: c[undoing ? "after" : "before"], after: c[direction] })),
      false,
      movement,
      group,
      () => {
        if (!from.current.includes(group)) return;
        from.current = from.current.filter((g) => g !== group);
        if (!undoing || serial.current === revision + 1) to.current.push(group);
      },
    );
  }
  return { history, resetHistory, trimHistory, save, replaceAtomically, commitGroup, replay };
}
