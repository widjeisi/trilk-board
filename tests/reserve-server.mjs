// Exercise real migrations and controllers. Only the in-memory harness may run this file.
import assert from "node:assert/strict";
import { authorizeTestFetch, clearTestBoard } from "./authorized-fetch.mjs";

import { BOARD_WIRE, readSync } from "../lib/board-wire.ts";

const db = globalThis.testEnv?.DB;
assert.ok(db);
const origin = process.env.TEST_ORIGIN;
await authorizeTestFetch(origin);
const created = await fetch(origin + "/api/rooms", { method: "POST" });
assert.equal(created.status, 201);
const room = (await created.json()).id;
const url = origin + "/api/board/" + room;
await clearTestBoard(url);
async function request(body, status = 200) {
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: BOARD_WIRE },
    body: JSON.stringify(body),
  });
  const result = await readSync(response);
  assert.equal(response.status, status, JSON.stringify([body.op, body.operationId, result.error]));
  return result;
}
const snapshot = (extra = {}) =>
  request({ op: "sync", protocol: 4, client: "reader", heartbeat: false, cursor: -1, ...extra });
const { generation } = (await snapshot()).room;
const item = (i) => ({
  id: "r" + i,
  kind: "rect",
  x: i,
  y: 30,
  w: 5,
  h: 6,
  size: 2,
  created: Date.now() - 5000 + i,
  color: "#123456",
  commit: "commit" + i,
});
const upserts = Array.from({ length: 800 }, (_, i) => item(i));
const op = (body) => request({ operationId: crypto.randomUUID(), generation, ...body });
const restore = {
  op: "settings",
  limit: 100000,
  previous: 100000,
  restoreReserve: true,
  operationId: crypto.randomUUID(),
};
async function check(visible, units, first) {
  const { room, items } = await snapshot();
  assert.equal(items.filter((x) => !x.deleted).length, visible);
  assert.equal(room.reserve_units, units);
  assert.equal(
    items.some((x) => x.id === "r0" && !x.deleted),
    first,
  );
}
await op({
  op: "batch",
  upserts,
  removeIds: [],
  expected: upserts.map((i) => ({ id: i.id, exists: false })),
});
await check(800, 0, true);
await op({ op: "put", item: item(800), expected: [{ id: "r800", exists: false }] });
await op({ op: "settings", limit: 100000, previous: 40000 });
await check(800, 50, false);
await op({ ...restore, operationId: crypto.randomUUID() });
await check(800, 50, false);
await op({ op: "delete", itemId: "r800", expected: [{ id: "r800", exists: true, commit: "commit800" }] });
await check(799, 50, false);
const result = await op(restore);
await check(800, 0, true);
assert.equal((await op(restore)).revision, result.revision);
await check(800, 0, true);
console.log("PASS explicit reserve recovery at maximum capacity, no implicit restore on deletion");
