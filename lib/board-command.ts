import type { BoardItem } from "./board";

export type ExpectedItem = { id: string; exists: boolean; commit?: string; version?: number };
type BoardBatch = {
  op: "batch";
  restore?: boolean;
  operationId: string;
  upserts: BoardItem[];
  removeIds: string[];
  expected: ExpectedItem[];
};
export type Command = (
  | BoardBatch
  | { op: "put"; item: BoardItem; expected?: ExpectedItem[] }
  | { op: "delete"; itemId: string; expected?: ExpectedItem[] }
  | { op: "move"; expected: ExpectedItem[]; dx: number; dy: number }
  | { op: "clear"; expectedRevision: number }
  | { op: "title"; title: string; previous?: string }
  | { op: "settings"; limit: number; previous?: number; restoreReserve?: true }
) & { operationId?: string; generation?: number };

// Binary strokes keep points in the packet, never twice in IndexedDB.
export type QueuedCommand = (Command | { op: "put"; item?: never; expected: ExpectedItem[] }) & {
  operationId: string;
  generation: number;
};
