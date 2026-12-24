import { participantName } from "@/lib/participant";
import { BOARD_WIRE, decodePacket, JSON_LIMIT, MAX_BATCH_BYTES, readBounded } from "@/lib/board-wire";
import { snapshotQueries, readSnapshot, syncResponse } from "@/lib/sync-snapshot";
import { waitForRevision } from "@/lib/room-events";
import type { Signal } from "@/lib/realtime";
import { requireBoardAccess, boardDraftScope, draftTicket, previousDraftScope } from "@/lib/board-access";
import { env } from "cloudflare:workers";
import { cleanItem } from "@/lib/clean-board-item";
import { writeBoard } from "@/lib/board-batch";
type Context = { params: Promise<{ id: string }> };
const json = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
const signalId = (v: unknown) => typeof v === "string" && /^[\w-]{1,80}$/.test(v);
const finite = (v: unknown) => typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e7;
function cleanup(db: D1Database, id: string, now: number) {
  return [
    db.prepare("DELETE FROM presence WHERE room=? AND seen<?").bind(id, now - 60000),
    db
      .prepare(
        "UPDATE rooms SET min_revision=max(min_revision,COALESCE((SELECT MAX(version) FROM items WHERE room=? AND deleted=1 AND deleted_at<?),0)) WHERE id=? AND EXISTS (SELECT 1 FROM items WHERE room=? AND deleted=1 AND deleted_at<?)",
      )
      .bind(id, now - 120000, id, id, now - 120000),
    db.prepare("DELETE FROM items WHERE room=? AND deleted=1 AND deleted_at<?").bind(id, now - 120000),
    db.prepare("DELETE FROM board_operations WHERE room=? AND created<?").bind(id, now - 86400000),
  ];
}
export async function POST(request: Request, context: Context) {
  const denied = await requireBoardAccess(request, env);
  if (denied) return denied;
  const { id } = await context.params;
  if (!/^[a-f0-9]{32}$/.test(id)) return json({ error: "Доска не найдена" }, 404);
  if (request.headers.get("origin") && request.headers.get("origin") !== new URL(request.url).origin)
    return json({ error: "Недопустимый источник" }, 403);
  const binary = request.headers.get("Content-Type") === BOARD_WIRE;
  const limit = binary ? MAX_BATCH_BYTES : JSON_LIMIT;
  if (Number(request.headers.get("content-length")) > limit)
    return json({ error: "Слишком большой запрос" }, 413);
  try {
    const raw = await readBounded(request, limit);
    if (!raw) return json({ error: "Слишком большой запрос" }, 413);
    let body;
    try {
      body = binary ? decodePacket(raw, "upserts") : JSON.parse(new TextDecoder().decode(raw));
    } catch {
      return json({ error: "Повреждённые данные доски" }, 400);
    }
    if (binary && body?.op !== "batch") return json({ error: "Ожидалась группа объектов" }, 400);
    if (!body || typeof body !== "object") return json({ error: "Некорректный запрос" }, 400);
    const db = env.DB!;
    if (body.op !== "sync" && body.op !== "live") return writeBoard(db, id, body, env.ROOM_EVENTS);
    if (typeof body.client !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(body.client))
      return json({ error: "Некорректный участник" }, 400);
    const longPoll =
      body.op === "sync" &&
      body.protocol === 4 &&
      body.wait === true &&
      Number.isSafeInteger(body.cursor) &&
      body.cursor >= 0 &&
      !body.signals?.length;
    if (longPoll) await waitForRevision(db, id, body.cursor, request.signal);
    const heartbeat = !(body.protocol >= 2) || body.heartbeat !== false;
    if (heartbeat || body.op === "live" || body.signals?.length) {
      if (!(await db.prepare("SELECT id FROM rooms WHERE id=?").bind(id).first()))
        return json({ error: "Доска не найдена" }, 404);
    }
    const now = Date.now();
    {
      let preview = null;
      if (body.preview) {
        try {
          const p = cleanItem(body.preview);
          if (p.kind === "stroke") preview = JSON.stringify(p);
        } catch {}
      }
      const updatePresence = db
        .prepare(
          "INSERT INTO presence(room,id,name,color,x,y,preview,seen) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(room,id) DO UPDATE SET name=excluded.name,color=excluded.color,x=excluded.x,y=excluded.y,preview=CASE WHEN ? THEN presence.preview ELSE excluded.preview END,seen=excluded.seen",
        )
        .bind(
          id,
          body.client,
          participantName(body.name),
          typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : "#2d50ff",
          finite(body.x) ? body.x : null,
          finite(body.y) ? body.y : null,
          preview,
          now,
          body.op === "sync" && body.live_separate ? 1 : 0,
        );
      const readPeople = db
        .prepare(
          body.protocol >= 2
            ? "SELECT id,name,color,x,y,NULL AS preview,seen FROM presence WHERE room=? AND seen>?"
            : "SELECT id,name,color,x,y,preview,seen FROM presence WHERE room=? AND seen>?",
        )
        .bind(id, now - 8000);
      const people = (rows: unknown[]) =>
        (rows as { preview: string | null }[]).map((p) => ({
          ...p,
          preview: p.preview ? JSON.parse(p.preview) : null,
        }));
      if (body.op === "live") {
        const result = await db.batch([updatePresence, readPeople]);
        return json({ people: people(result[1].results), time: now });
      }
      const cursor = Number.isSafeInteger(body.cursor) && body.cursor >= 0 ? body.cursor : -1;
      const signalCursor =
        Number.isSafeInteger(body.signal_cursor) && body.signal_cursor >= 0 ? body.signal_cursor : 0;
      const outgoing = Array.isArray(body.signals)
        ? body.signals
            .slice(0, 24)
            .filter(
              (s: Signal) =>
                s &&
                signalId(s.key) &&
                signalId(s.to) &&
                s.payload &&
                ["offer", "answer", "candidate"].includes(s.payload.type) &&
                signalId(s.payload.session) &&
                JSON.stringify(s.payload).length <= 16000,
            )
        : [];

      const writes = [
        ...(heartbeat ? [updatePresence, ...cleanup(db, id, now)] : []),
        ...outgoing.map((s: Signal) =>
          db
            .prepare(
              "INSERT OR IGNORE INTO signals(room,sender,recipient,message_id,payload,created) VALUES(?,?,?,?,?,?)",
            )
            .bind(id, body.client, s.to, s.key, JSON.stringify(s.payload), now),
        ),
        ...(heartbeat
          ? [db.prepare("DELETE FROM signals WHERE room=? AND created<?").bind(id, now - 60000)]
          : []),
      ];
      const queries = snapshotQueries(db, id, cursor, body.protocol || 1, body.generation);
      const results = (
        await db.batch([
          ...writes,
          ...queries,
          readPeople,
          db
            .prepare(
              "SELECT seq,sender,payload FROM signals WHERE room=? AND recipient=? AND seq>? AND created>? ORDER BY seq LIMIT 100",
            )
            .bind(id, body.client, signalCursor, now - 60000),
        ])
      ).slice(writes.length);
      if (!results[0].results.length) return json({ error: "Доска не найдена" }, 404);
      const data = readSnapshot(
        results.slice(0, queries.length),
        cursor,
        body.protocol === 4 ? body.generation : undefined,
      );
      const draftScope = body.protocol >= 3 && data.full ? await boardDraftScope(request) : undefined;
      const signals = results.at(-1)!.results as { seq: number; sender: string; payload: string }[];
      const recovery =
        body.protocol === 4 && draftScope
          ? {
              ticket: await draftTicket(id, draftScope, env),
              previous: await previousDraftScope(id, body.draftTicket, env),
            }
          : {};
      const response = {
        ...data,
        ...recovery,
        draftScope,
        people: people(results.at(-2)!.results),
        signals: signals.map((s) => ({ ...s, payload: JSON.parse(s.payload) })),
        time: Date.now(),
        ...(body.protocol === 4 ? { protocol: 4, events: !!env.ROOM_EVENTS } : {}),
      };
      return syncResponse(response, body.protocol === 4 && request.headers.get("accept") === BOARD_WIRE);
    }
  } catch (error) {
    if (error instanceof SyntaxError) return json({ error: "Некорректный запрос" }, 400);
    console.error("Board sync failed", error instanceof Error ? error.message : "unknown");
    return json({ error: "Синхронизация временно недоступна" }, 503);
  }
}
