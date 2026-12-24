// Run after a local build with TRILK_ROOM_EVENTS=on. Ephemeral Worker, D1 and DO storage.
import { localWorker } from "./worker-fixture.mjs";
import assert from "node:assert/strict";
import { createBoardSession } from "../lib/board-access.ts";
import { decodePacket, encodePacket, BOARD_WIRE, readSync } from "../lib/board-wire.ts";

const bindings = {
  BOARD_PASSWORD_HASH: "v1:100000:" + "0".repeat(32) + ":" + "0".repeat(64),
  BOARD_SESSION_SECRET: crypto.randomUUID(),
};
const id = crypto.randomUUID().replaceAll("-", "");
const { mf } = await localWorker(bindings, id);
const clients = [];
try {
  const origin = "http://localhost";
  const url = origin + "/api/board/" + id;
  const cookie = "trilk-access=" + (await createBoardSession(bindings));
  const open = (headers) =>
    mf.dispatchFetch(url + "/events", { headers: { origin, cookie, Upgrade: "websocket", ...headers } });
  assert.equal((await open({ cookie: "" })).status, 401);
  assert.equal((await open({ origin: "http://other.invalid" })).status, 403);
  const write = async (body) => {
    const r = await mf.dispatchFetch(url, {
      method: "POST",
      headers: { cookie, origin, "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const text = await r.text();
    assert.ok(r.ok, text.slice(0, 240));
    return JSON.parse(text);
  };
  function receive(ws) {
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => reject(Error("Missing socket delivery")), 4000);
      ws.addEventListener(
        "message",
        (e) => {
          clearTimeout(t);
          try {
            const bytes = new Uint8Array(e.data);
            resolve(
              bytes[0] === 123
                ? JSON.parse(new TextDecoder().decode(bytes))
                : decodePacket(bytes.buffer, "items"),
            );
          } catch (err) {
            reject(err);
          }
        },
        { once: true },
      );
    });
  }
  for (const count of [2, 5, 20]) {
    while (clients.length < count - 1) {
      const response = await open();
      assert.equal(response.status, 101);
      response.webSocket.accept();
      clients.push(response.webSocket);
    }
    const item = {
      kind: "stroke",
      id: "stroke" + count,
      commit: crypto.randomUUID(),
      color: "#123456",
      size: 2,
      x: 2,
      y: 3,
      points: [
        [1, 1, 0.5],
        [25, 20, 0.5],
      ],
    };
    const ready = Promise.all(clients.map(receive));
    const put = await write({ op: "put", generation: 0, item });
    const replies = await ready;
    for (const d of replies) {
      assert.equal(d.room.revision, put.revision);
      assert.equal(d.base, put.revision - 1);
      assert.deepEqual(d.items[0].points, item.points);
    }
    const moved = Promise.all(clients.map(receive));
    const move = await write({
      op: "move",
      operationId: crypto.randomUUID(),
      generation: 0,
      dx: 5,
      dy: 10,
      expected: [{ id: item.id, exists: true, commit: item.commit }],
    });
    for (const d of await moved) {
      assert.equal(d.room.revision, move.revision);
      assert.equal(d.base, put.revision);
      assert.deepEqual(d.patch.moves[0].ids, [item.id]);
    }
    console.log("PASS · Local Worker WebSocket, D1, stroke + motion, participants", count);
  }
  const upserts = Array.from({ length: 3 }, (_, index) => ({
    kind: "stroke",
    id: "restore" + index,
    commit: crypto.randomUUID(),
    color: "#123456",
    size: 2,
    x: 2,
    y: 3,
    points: Array.from({ length: 12000 }, (_, i) => [
      Math.fround(Math.cos(i) * 230),
      Math.fround(Math.sin(i) * 170),
      0.5,
    ]),
  }));
  const operationId = crypto.randomUUID();
  const data = encodePacket(
    {
      op: "batch",
      restore: true,
      operationId,
      generation: 0,
      removeIds: [],
      expected: upserts.map((i) => ({ id: i.id, exists: false })),
    },
    "upserts",
    upserts,
  );
  const writeBatch = () =>
    mf.dispatchFetch(url, {
      method: "POST",
      headers: { cookie, origin, "Content-Type": BOARD_WIRE },
      body: data,
    });
  const ready = Promise.all(clients.map(receive));
  const first = await writeBatch();
  assert.equal(first.status, 200, await first.text());
  for (const event of await ready) {
    assert.equal(event.items.length, 3);
    assert.deepEqual(event.items[1].points, upserts[1].points);
  }
  const duplicate = await (await writeBatch()).json();
  assert.equal(duplicate.duplicate, true);
  const snapshot = await readSync(
    await mf.dispatchFetch(url, {
      method: "POST",
      headers: { cookie, origin, "Content-Type": "application/json", Accept: BOARD_WIRE },
      body: JSON.stringify({ op: "sync", protocol: 4, cursor: -1, heartbeat: false, client: "reconnect" }),
    }),
  );
  assert.equal(snapshot.room.revision, duplicate.revision);
  assert.equal(snapshot.items.length, 6);
  assert.equal(
    snapshot.items.reduce((n, i) => n + i.points.length, 0),
    36006,
  );
  console.log("PASS · Atomic 36,000-point restore, all 19 subscribers, repeated write and reconnect");
  for (const limit of [36000, 40000]) {
    const delivered = Promise.all(clients.map(receive));
    const {revision} = await write({op:"settings", generation:0, limit, operationId:crypto.randomUUID()});
    for (const d of await delivered) {
      assert.equal(d.room.revision,revision);
      assert.equal(d.room.reserve_units,limit===36000 ? 6 : 0);
      assert.equal(d.items.length,3);
      assert.ok(d.items.every(i=>limit===36000 ? i.deleted===1 && !i.points : i.points.length===2));
    }
  }
  console.log("PASS · All 19 subscribers hide and recover exactly three strokes");
} finally {
  for (const socket of clients) socket.close(1000);
  await mf.dispose();
}
