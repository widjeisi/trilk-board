import { RESERVED, unitsSQL } from "./ink-buffer.ts";
import type { Motion } from "./board-wire.ts";
import type { RemoteItem } from "./board-document.ts";
import { BOARD_WIRE, encodePacket } from "./board-wire.ts";

type Room = {
  id: string;
  generation: number;
  revision: number;
  min_revision: number;
  ink_limit: number;
  reserve_units: number;
  title: string;
};
type Row = {
  id: string;
  deleted: number;
  created: number;
  version: number;
  payload: string;
  fading: number | null;
};
type Log = { revision: number; motion: string };
const MAX_MOVES = 32;

// Room, log and objects are read by one D1 batch. Only suppress object bodies
// when the entire gap consists of committed moves for the requested generation.
export function snapshotQueries(
  db: D1Database,
  id: string,
  cursor: number,
  protocol: number,
  generation: unknown,
) {
  const compact = protocol >= 4 && cursor >= 0 && Number.isSafeInteger(generation);
  const motion = compact
    ? `r.generation=? AND ?>=r.min_revision AND r.revision-? BETWEEN 1 AND ${MAX_MOVES}
    AND (SELECT COUNT(*) FROM board_operations o WHERE o.room=r.id AND o.revision>? AND o.revision<=r.revision AND o.motion IS NOT NULL)=r.revision-?`
    : "0";
  return [
    db.prepare(`SELECT rooms.*, (SELECT COALESCE(SUM(${unitsSQL}),0) FROM items
      WHERE room=rooms.id AND deleted=${RESERVED}) AS reserve_units FROM rooms WHERE id=?`).bind(id),
    db
      .prepare(
        `SELECT i.id,i.version,i.created,i.fading,i.deleted,
      CASE WHEN i.deleted=0 THEN i.payload END AS payload
      FROM items i JOIN rooms r ON i.room=r.id WHERE r.id=?
      AND (i.version>? OR ?<r.min_revision OR ?>r.revision OR (? IS NOT NULL AND r.generation<>?))
      AND (i.deleted=0 OR ?=0 OR (? >= r.min_revision AND ?<=r.revision AND (? IS NULL OR r.generation=?)))
      AND NOT (${motion}) ORDER BY i.rowid`,
      )
      .bind(
        id,
        cursor,
        cursor,
        cursor,
        compact ? generation : null,
        compact ? generation : null,
        protocol >= 3 ? 1 : 0,
        cursor,
        cursor,
        compact ? generation : null,
        compact ? generation : null,
        ...(compact ? [generation, cursor, cursor, cursor, cursor] : []),
      ),
    ...(compact
      ? [
          db
            .prepare(
              `SELECT o.revision,o.motion FROM board_operations o JOIN rooms r ON o.room=r.id
      WHERE o.room=? AND r.generation=? AND ?>=r.min_revision AND r.revision-? BETWEEN 1 AND ${MAX_MOVES}
      AND o.revision>? AND o.revision<=r.revision AND o.motion IS NOT NULL ORDER BY o.revision`,
            )
            .bind(id, generation, cursor, cursor, cursor),
        ]
      : []),
  ];
}

export function readSnapshot(results: D1Result<unknown>[], cursor: number, generation?: unknown) {
  const room = results[0].results[0] as Room;
  const full =
    cursor < room.min_revision ||
    cursor > room.revision ||
    (Number.isSafeInteger(generation) && room.generation !== generation);
  const log = (results[2]?.results ?? []) as Log[];
  const items = (results[1].results as Row[]).map(
    (i): RemoteItem =>
      i.deleted
        ? { id: i.id, version: i.version, deleted: 1 }
        : {
            ...JSON.parse(i.payload),
            id: i.id,
            version: i.version,
            created: i.created,
            fading: i.fading,
            deleted: 0,
          },
  );
  if (!full && log.length > 0 && log.length === room.revision - cursor) {
    if (!log.every((row, i) => row.revision === cursor + i + 1)) throw Error("Разрыв истории");
    return {
      room,
      full,
      items,
      patch: {
        base: cursor,
        generation: room.generation,
        moves: log.map((row) => JSON.parse(row.motion) as Motion),
      },
    };
  }
  return { room, full, items };
}

export function syncResponse<T extends { items: RemoteItem[] }>(data: T, binary: boolean) {
  if (binary && data.items.some((i) => !i.deleted && i.kind === "stroke")) {
    return new Response(encodePacket(data, "items", data.items), {
      headers: { "Content-Type": BOARD_WIRE, "Cache-Control": "no-store" },
    });
  }
  return Response.json(data, { headers: { "Cache-Control": "no-store" } });
}
