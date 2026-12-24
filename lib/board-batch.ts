import { firstCharacters, TITLE_LIMIT } from "./text-limits.ts";
import { wakeReaders, roomHub } from "./room-events.ts";
import type { BoardItem } from "./board";
import { BoardInputError, cleanItem, type ValidatedItem } from "./clean-board-item.ts";
import { geometryDependencies, type GeoSpec } from "./geometry.ts";
import {
  MAX_BOARD_ITEMS,
  RESERVED,
  bufferEntry,
  bufferUnits,
  unitsSQL,
  planBuffer,
  type BufferEntry,
} from "./ink-buffer.ts";

import type { Command, ExpectedItem } from "./board-command";
import { MIN_INK_LIMIT, MAX_INK_LIMIT } from "./ink-buffer.ts";
type Receipt = { request_hash: string | null; revision: number; nonce: string };
type Room = { revision: number; generation: number; ink_limit: number };
type DependencyRow = {
  id: string;
  spec: string | null;
  created: number;
  points: number;
  reserved: number | null;
};
class BoardConflict extends Error {}
const validId = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,80}$/.test(v);
const revision = (v: unknown) => Number.isSafeInteger(v) && Number(v) >= 0;
const stale = "Доска изменилась у другого участника. Обновляем данные.";
const invalid = () => new BoardInputError("Некорректная команда доски");

function validateExpected(ids: string[], expected: ExpectedItem[] | undefined, required: boolean) {
  if (
    !ids.length ||
    ids.length > MAX_BOARD_ITEMS ||
    ids.some((id) => !validId(id)) ||
    new Set(ids).size !== ids.length
  )
    throw invalid();
  if (expected === undefined && !required) return [];
  if (!Array.isArray(expected) || expected.length !== ids.length) throw invalid();
  const remaining = new Set(ids);
  for (const e of expected) {
    if (
      !e ||
      !remaining.delete(e.id) ||
      typeof e.exists !== "boolean" ||
      (e.commit !== undefined && !validId(e.commit)) ||
      (e.version !== undefined && !revision(e.version))
    )
      throw invalid();
  }
  return expected;
}

// Read only geometry dependencies, never the points of unrelated strokes.
// Its room revision is checked again inside the write transaction.
function validateDependencies(
  rows: DependencyRow[],
  upserts: BoardItem[],
  remove: string[],
  cascade: boolean,
) {
  const dependencies = new Map(
    rows.map((r) => [r.id, r.spec ? geometryDependencies(JSON.parse(r.spec) as GeoSpec) : []]),
  );
  for (const item of upserts) dependencies.set(item.id, geometryDependencies(item.geometry));
  const removed = new Set(remove);
  if (removed.size) {
    const dependents = new Map<string, string[]>();
    for (const [id, refs] of dependencies)
      for (const ref of refs) {
        if (!dependents.has(ref)) dependents.set(ref, []);
        dependents.get(ref)!.push(id);
      }
    // Set iteration also visits dependencies added during the walk.
    for (const root of removed)
      for (const id of dependents.get(root) ?? []) {
        if (removed.has(id)) continue;
        if (!cascade) throw new BoardConflict(stale);
        removed.add(id);
      }
  }
  const done = new Set<string>(),
    visiting = new Set<string>();
  function visit(id: string) {
    if (done.has(id)) return;
    const refs = dependencies.get(id);
    if (!refs || removed.has(id)) throw new BoardConflict("Исходная фигура уже удалена.");
    if (visiting.has(id)) throw new BoardInputError("Циклическое построение");
    visiting.add(id);
    refs.forEach(visit);
    visiting.delete(id);
    done.add(id);
  }
  for (const item of upserts) visit(item.id);
  return [...removed];
}

async function fingerprint(body: Command) {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

function prepareCommand(body: Command) {
  if (!body || (body.generation !== undefined && !revision(body.generation))) throw invalid();
  const id = body.operationId ?? (body.op === "put" ? body.item?.commit : undefined) ?? crypto.randomUUID();
  if (!validId(id)) throw invalid();
  let upserts: ValidatedItem[] = [],
    remove: string[] = [],
    expected: ExpectedItem[] = [];
  switch (body.op) {
    case "clear":
      if (!body.operationId || !revision(body.expectedRevision))
        throw new BoardConflict("Обновите доску и подтвердите очистку заново.");
      break;
    case "put":
      upserts = [cleanItem(body.item)];
      expected = validateExpected([body.item.id], body.expected, !!body.operationId);
      break;
    case "delete":
      remove = [body.itemId];
      expected = validateExpected(remove, body.expected, !!body.operationId);
      break;
    case "batch":
      if (!body.operationId || !Array.isArray(body.upserts) || !Array.isArray(body.removeIds))
        throw invalid();
      upserts = body.upserts.map(cleanItem);
      remove = body.removeIds;
      expected = validateExpected([...upserts.map((i) => i.id), ...remove], body.expected, true);
      break;
    case "move":
      if (
        !body.operationId ||
        !Array.isArray(body.expected) ||
        ![body.dx, body.dy].every((n) => Number.isFinite(n) && Math.abs(n) < 1e7)
      )
        throw invalid();
      expected = validateExpected(
        body.expected.map((e) => e?.id),
        body.expected,
        true,
      );
      if (expected.some((e) => !e.exists)) throw invalid();
      break;
    case "settings":
      if (body.restoreReserve !== undefined && (body.restoreReserve !== true || body.previous !== body.limit))
        throw invalid();
      if (!Number.isInteger(body.limit) || body.limit < MIN_INK_LIMIT || body.limit > MAX_INK_LIMIT)
        throw invalid();
      break;
    case "title":
      if (typeof body.title !== "string" || !body.title.trim()) throw invalid();
      break;
    default:
      throw invalid();
  }

  return { id, upserts, remove, expected };
}

async function applyCommand(db: D1Database, room: string, body: Command, now: number) {
  const prepared = prepareCommand(body);
  const { id, upserts, remove, expected } = prepared;
  const hash = await fingerprint(body);
  const receipt = db
    .prepare("SELECT nonce,request_hash,revision FROM board_operations WHERE room=? AND id=?")
    .bind(room, id);
  const result = (record: Receipt, duplicate: boolean) => {
    if (record.request_hash !== hash) throw new BoardConflict("Идентификатор операции уже использован.");
    return { ok: true, duplicate, revision: record.revision };
  };
  const needsDependencies =
    remove.length > 0 ||
    upserts.some((i) => i.kind === "geometry" && geometryDependencies(i.geometry).length);
  const snapshot = db.prepare("SELECT revision,generation,ink_limit FROM rooms WHERE id=?").bind(room);
  const checkBuffer = needsDependencies || body.op === "settings" || upserts.length > 0;
  // Do not fetch the object index for ordinary writes with space left. The
  // conservative upper bound includes any existing version of each upsert.
  const incoming = upserts.reduce((sum, item) => sum + bufferUnits(item), 0);
  const fits = `(SELECT COUNT(*) + ? <= ? AND COALESCE(SUM(${unitsSQL}),0) + ? <=
    (SELECT ink_limit FROM rooms WHERE id=?) FROM items WHERE room=? AND deleted=0)`;
  const limits = [upserts.length, MAX_BOARD_ITEMS, incoming, room, room];
  const alwaysRead = needsDependencies || body.op === "settings";
  const getIndex = db
    .prepare(
      `SELECT id, created, ${unitsSQL} AS points,
       CASE WHEN deleted=${RESERVED} THEN version END AS reserved,
       CASE WHEN kind='geometry' THEN json_extract(payload,'$.geometry') END AS spec
     FROM items WHERE room=? AND deleted IN (0,${RESERVED}) ${alwaysRead ? "" : "AND NOT " + fits}
     ORDER BY rowid`,
    )
    .bind(room, ...(alwaysRead ? [] : limits));
  const assets = upserts.flatMap((i) => (i.kind === "image" ? [i.assetId] : []));
  const getAssets = db
    .prepare("SELECT id FROM assets WHERE room=? AND pending=0 AND id IN (SELECT value FROM json_each(?))")
    .bind(room, JSON.stringify(assets));

  for (let attempt = 0; attempt < 8; attempt++) {
    const reads = await db.batch([
      receipt,
      snapshot,
      ...(checkBuffer ? [getIndex] : []),
      ...(assets.length ? [getAssets] : []),
    ]);
    const existing = reads[0].results[0] as Receipt | undefined;
    if (existing) return result(existing, true);
    const state = reads[1].results[0] as Room | undefined;
    if (!state) return null;
    if (body.generation !== undefined && state.generation !== body.generation) throw new BoardConflict(stale);
    if (body.op === "clear" && state.revision !== body.expectedRevision) throw new BoardConflict(stale);
    if (assets.length && reads.at(-1)!.results.length !== new Set(assets).size)
      throw new BoardInputError("Изображение не найдено на этой доске");
    const rows = checkBuffer ? (reads[2].results as DependencyRow[]) : [];
    const removed = needsDependencies
      ? validateDependencies(
          rows.filter((r) => r.reserved === null),
          upserts,
          remove,
          body.op === "delete" && !expected.length,
        )
      : remove;
    const indexed = alwaysRead || rows.length > 0 || incoming > state.ink_limit;
    const entries = new Map<string, BufferEntry>();
    if (indexed) {
      for (const row of rows)
        entries.set(row.id, {
          id: row.id,
          created: row.created,
          points: row.points,
          reservedAt: row.reserved ?? undefined,
          parents: row.spec ? geometryDependencies(JSON.parse(row.spec)) : undefined,
        });
      for (const key of removed) entries.delete(key);
      for (const item of upserts) {
        const entry = bufferEntry(item);
        // ON CONFLICT keeps the original insertion order and creation time.
        entry.created = entries.get(item.id)?.created ?? entry.created;
        entries.set(item.id, entry);
      }
    }
    const limit = body.op === "settings" ? body.limit : state.ink_limit;
    const plan = planBuffer(
      [...entries.values()],
      limit,
      limit > state.ink_limit || (body.op === "settings" && body.restoreReserve === true),
      state.revision + 1,
    );
    const nonce = crypto.randomUUID();
    const statements = buildStatements(db, room, body, prepared, {
      state,
      plan,
      indexed,
      removed,
      assets,
      incoming,
      hash,
      nonce,
      now,
      fits,
      limits,
    });
    const writes = await db.batch([...statements, receipt, snapshot]);
    const saved = writes.at(-2)!.results[0] as Receipt | undefined;
    if (saved) return result(saved, saved.nonce !== nonce);
    const latest = writes.at(-1)!.results[0] as Room;
    if (checkBuffer && latest.revision !== state.revision && latest.generation === state.generation) continue;
    if (body.op === "batch" && body.restore)
      throw new BoardConflict(
        "Объекты изменились или не хватает места для восстановления. Отмена не применена.",
      );
    if (body.op === "settings" || body.op === "title") throw new BoardConflict(stale);
    throw new BoardConflict("Объект изменился или превышен лимит 800 объектов. Обновляем доску.");
  }
  throw new BoardConflict(stale);
}

// Keep the compare-and-set guard and every dependent change in one D1 batch.
function buildStatements(
  db: D1Database,
  room: string,
  body: Command,
  { id, upserts, expected }: ReturnType<typeof prepareCommand>,
  {
    state,
    plan,
    indexed,
    removed,
    assets,
    incoming,
    hash,
    nonce,
    now,
    fits,
    limits,
  }: {
    state: Room;
    plan: ReturnType<typeof planBuffer>;
    indexed: boolean;
    removed: string[];
    assets: string[];
    incoming: number;
    hash: string;
    nonce: string;
    now: number;
    fits: string;
    limits: (string | number)[];
  },
) {
  const conditions = ["r.id=?", "r.generation=?"];
  const values: (string | number)[] = [room, state.generation];
  if (indexed || body.op === "clear") {
    conditions.push("r.revision=?");
    values.push(state.revision);
  }
  if (body.op === "settings" && body.previous !== undefined) {
    if (!Number.isInteger(body.previous)) throw invalid();
    conditions.push("r.ink_limit=?");
    values.push(body.previous);
  }
  if (body.op === "title" && body.previous !== undefined) {
    if (typeof body.previous !== "string") throw invalid();
    conditions.push("r.title=?");
    values.push(body.previous);
  }
  if (assets.length) {
    conditions.push(
      "(?=(SELECT COUNT(*) FROM assets WHERE room=r.id AND pending=0 AND id IN (SELECT value FROM json_each(?))))",
    );
    values.push(new Set(assets).size, JSON.stringify(assets));
  }
  if (expected.length) {
    conditions.push(`NOT EXISTS (
        SELECT 1 FROM json_each(?) e
        LEFT JOIN items i ON i.room=r.id AND i.id=json_extract(e.value,'$.id') AND i.deleted=0
        WHERE CASE WHEN json_extract(e.value,'$.exists')=1 THEN
          i.id IS NULL OR i.fading IS NOT NULL OR
          COALESCE(json_extract(i.payload,'$.commit'),'')<>COALESCE(json_extract(e.value,'$.commit'),'') OR
          (json_extract(e.value,'$.version') IS NOT NULL AND i.version<>json_extract(e.value,'$.version'))
        ELSE i.id IS NOT NULL END)`);
    values.push(JSON.stringify(expected));
  }
  if (upserts.length) {
    // Fast path: another simultaneous insertion may have filled the board.
    if (!indexed) {
      conditions.push(`(r.revision=? OR ${fits})`);
      values.push(state.revision, ...limits);
    }
    // Undo must never displace objects added by another participant. Test both
    // limits in the same guarded statement that reserves the revision.
    if (body.op === "batch" && body.restore === true) {
      const replaced = JSON.stringify([...upserts.map((i) => i.id), ...removed]);
      conditions.push(`(SELECT COUNT(*)+?<=? AND COALESCE(SUM(${unitsSQL}),0)+?<=r.ink_limit
          FROM items WHERE room=r.id AND deleted=0 AND id NOT IN (SELECT value FROM json_each(?)))`);
      values.push(upserts.length, MAX_BOARD_ITEMS, incoming, replaced);
    }
    // A stale local write or Undo must not bypass reserve restoration.
    conditions.push(`NOT EXISTS (SELECT 1 FROM items WHERE room=r.id
          AND (deleted=${RESERVED} OR (fading IS NOT NULL AND deleted=0))
          AND id IN (SELECT value FROM json_each(?)))`);
    values.push(JSON.stringify(upserts.map((i) => i.id)));
  }
  if (body.op === "move") {
    conditions.push(`NOT EXISTS (SELECT 1 FROM items WHERE room=r.id
        AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?))
        AND (abs(json_extract(payload,'$.x')+?)>=10000000 OR abs(json_extract(payload,'$.y')+?)>=10000000))`);
    values.push(JSON.stringify(expected), body.dx, body.dy);
  }

  // Only the transaction holding this nonce may change the document.
  const guard = "EXISTS (SELECT 1 FROM board_operations WHERE room=? AND id=? AND nonce=?)";
  const token = [room, id, nonce];
  const statements = [
    db
      .prepare(
        `INSERT OR IGNORE INTO board_operations(room,id,nonce,created,request_hash,revision)
      SELECT r.id,?,?,?,?,r.revision+1 FROM rooms r WHERE ${conditions.join(" AND ")}`,
      )
      .bind(id, nonce, now, hash, ...values),
  ];
  const set = ["revision=revision+1"],
    args: (string | number)[] = [];
  if (body.op === "clear") set.push("generation=generation+1");
  if (body.op === "title") {
    set.push("title=?");
    args.push(firstCharacters(body.title.trim(), TITLE_LIMIT).trimEnd());
  }
  if (body.op === "settings") {
    set.push("ink_limit=?");
    args.push(body.limit);
  }
  statements.push(
    db.prepare(`UPDATE rooms SET ${set.join(",")} WHERE id=? AND ${guard}`).bind(...args, room, ...token),
  );
  if (body.op === "move") {
    const motion = JSON.stringify({
      operationId: id,
      dx: body.dx,
      dy: body.dy,
      ids: expected.map((e) => e.id),
    });
    statements.push(
      db
        .prepare("UPDATE board_operations SET motion=? WHERE room=? AND id=? AND nonce=?")
        .bind(motion, ...token),
    );
  }
  // A single atomic D1 batch, with bounded individual SQL values for large undo.
  for (const chunk of splitValues(upserts))
    statements.push(
      db
        .prepare(
          `INSERT INTO items(room,id,kind,payload,points,created,version)
      SELECT ?,json_extract(value,'$[1].id'),json_extract(value,'$[1].kind'),json_extract(value,'$[1]'),
        json_extract(value,'$[0]'),json_extract(value,'$[1].created'),(SELECT revision FROM rooms WHERE id=?)
      FROM json_each(?) WHERE ${guard}
      ON CONFLICT(room,id) DO UPDATE SET kind=excluded.kind,payload=excluded.payload,points=excluded.points,
        deleted=0,deleted_at=NULL,fading=NULL,version=excluded.version`,
        )
        .bind(room, room, chunk, ...token),
    );
  if (removed.length || body.op === "clear")
    statements.push(
      db
        .prepare(
          `UPDATE items SET deleted=1,points=0,deleted_at=?,payload='{}',
      version=(SELECT revision FROM rooms WHERE id=?)
      WHERE room=? AND ${body.op === "clear" ? "deleted IN (0," + RESERVED + ")" : "deleted=0"} ${removed.length ? "AND id IN (SELECT value FROM json_each(?))" : ""} AND ${guard}`,
        )
        .bind(now, room, room, ...(removed.length ? [JSON.stringify(removed)] : []), ...token),
    );
  if (body.op === "move")
    statements.push(
      db
        .prepare(
          `UPDATE items SET payload=json_set(payload,
      '$.x',json_extract(payload,'$.x')+?,'$.y',json_extract(payload,'$.y')+?,'$.commit',?),
      version=(SELECT revision FROM rooms WHERE id=?) WHERE room=? AND deleted=0
      AND id IN (SELECT json_extract(value,'$.id') FROM json_each(?)) AND ${guard}`,
        )
        .bind(body.dx, body.dy, id, room, room, JSON.stringify(expected), ...token),
    );
  // These updates share the write nonce and revision with the insertion.
  // The reserve never enters ordinary snapshots or move patches.
  const transition = (ids: string[], assignment: string, args: number[] = []) => {
    if (!ids.length) return;
    statements.push(
      db
        .prepare(
          `UPDATE items SET ${assignment}, fading=NULL,
        version=(SELECT revision FROM rooms WHERE id=?)
        WHERE room=? AND id IN (SELECT value FROM json_each(?)) AND ${guard}`,
        )
        .bind(...args, room, room, JSON.stringify(ids), ...token),
    );
  };
  transition(plan.hide, `deleted=${RESERVED},deleted_at=NULL`);
  transition(plan.restore, "deleted=0,deleted_at=NULL");
  transition(plan.purge, "deleted=1,deleted_at=?,points=0,payload='{}'", [now]);
  if (assets.length) {
    statements.push(
      db
        .prepare(
          `UPDATE assets SET orphaned_at=NULL WHERE room=? AND id IN
        (SELECT value FROM json_each(?)) AND ${guard}`,
        )
        .bind(room, JSON.stringify(assets), ...token),
    );
  }
  if (
    plan.purge.length ||
    removed.length ||
    body.op === "clear" ||
    upserts.some((i) => i.kind !== "stroke")
  ) {
    statements.push(
      db
        .prepare(
          `UPDATE assets SET orphaned_at=? WHERE room=? AND pending=0
        AND orphaned_at IS NULL AND ${guard} AND id NOT IN
        (SELECT json_extract(payload,'$.assetId') FROM items WHERE room=? AND kind='image' AND deleted IN (0,${RESERVED})
        AND json_extract(payload,'$.assetId') IS NOT NULL)`,
        )
        .bind(now, room, ...token, room),
    );
  }
  return statements;
}

function splitValues(items: BoardItem[]) {
  const batches: string[] = [];
  let parts: string[] = [],
    size = 0;
  for (const item of items) {
    const value = JSON.stringify([bufferUnits(item), item]);
    const length = new TextEncoder().encode(value).length + 1;
    if (parts.length && size + length > 900000) {
      batches.push("[" + parts.join(",") + "]");
      parts = [];
      size = 0;
    }
    parts.push(value);
    size += length;
  }
  if (parts.length) batches.push("[" + parts.join(",") + "]");
  return batches;
}

export async function writeBoard(
  db: D1Database,
  room: string,
  command: Command,
  events?: DurableObjectNamespace,
) {
  const reply = (data: unknown, status: number) =>
    Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
  try {
    const result = await applyCommand(db, room, command, Date.now());
    if (result && !result.duplicate) {
      wakeReaders(room);
      if (events) {
        // A notification failure must never turn a committed write into an error.
        try {
          const { waitUntil } = await import("cloudflare:workers");
          waitUntil(
            roomHub(events, room)
              .fetch("https://room/publish", {
                method: "POST",
                body: JSON.stringify({ room, revision: result.revision, generation: command.generation }),
              })
              .then((r) => r.body?.cancel())
              .catch(() => {}),
          );
        } catch {
          /* clients also recover by cursor */
        }
      }
    }
    return result ? reply(result, 200) : reply({ error: "Доска не найдена" }, 404);
  } catch (error) {
    if (error instanceof BoardInputError) return reply({ error: error.message }, 400);
    if (error instanceof BoardConflict) return reply({ error: error.message }, 409);
    console.error("Board storage failed", error instanceof Error ? error.message : "unknown");
    return reply({ error: "Сохранение временно недоступно" }, 503);
  }
}
