// Exercise real migrations and controllers. Only the in-memory harness may run this file.
import assert from "node:assert/strict";
import { authorizeTestFetch, clearTestBoard } from "./authorized-fetch.mjs";
import { BoardDocument } from "../lib/board-document.ts";
import { BOARD_WIRE, readSync } from "../lib/board-wire.ts";

const db = globalThis.testEnv?.DB;
assert.ok(db);
const origin = process.env.TEST_ORIGIN;
await authorizeTestFetch(origin);
const created = await fetch(origin + "/api/rooms", {method:"POST"});
assert.equal(created.status, 201);
const room = (await created.json()).id;
const url = origin + "/api/board/" + room;
await clearTestBoard(url);
async function request(body, status = 200) {
  const response = await fetch(url, {method:"POST", headers:{"Content-Type":"application/json", Accept:BOARD_WIRE},
    body:JSON.stringify(body)});
  const result = await readSync(response);
  assert.equal(response.status, status, JSON.stringify([body.op,body.operationId,result.error]));
  return result;
}
const snapshot = (extra = {}) => request({op:"sync",protocol:4,client:"reader",heartbeat:false,cursor:-1,...extra});
let {revision, generation, title, ink_limit:limit} = (await snapshot()).room;
const mirror = new Map();
const peers = [1, 7, 39].map(period => ({
  period, cursor:-1, generation, doc:new BoardDocument(), items:new Map(),
}));
let deliveries = 0, compact = 0, duplicates = 0;
const summary = items => [...items].map(({id,x,y,text,commit,version}) =>
  [id,x,y,text,commit,version]).sort(([a],[b])=>a.localeCompare(b));
async function receive(peer) {
  const reply = await snapshot({cursor:peer.cursor, generation:peer.generation,client:"peer-"+peer.period});
  const updates = reply.patch
    ? peer.doc.expand(reply.patch, peer.cursor, reply.room.revision, peer.generation)
    : reply.items;
  assert.ok(updates);
  if (reply.patch) compact++;
  peer.doc.merge(peer.items, updates, reply.full, ()=>true, ()=>{});
  peer.cursor = reply.room.revision;
  peer.generation = reply.room.generation;
  assert.deepEqual([peer.cursor,peer.generation,reply.room.title,reply.room.ink_limit],
    [revision,generation,title,limit]);
  assert.deepEqual(summary(peer.items.values()),summary(mirror.values()),"diverged at revision "+revision);
  deliveries++;
  return reply;
}
const all = () => Promise.all(peers.map(receive));
const guard = id => mirror.has(id) ? {id,exists:true,commit:mirror.get(id).commit} : {id,exists:false};
const note = id => ({id,kind:"note",text:"Запись "+revision+" 👩‍🔬",x:revision%37,y:42,w:215,h:192,
  size:17,color:"#fff6d9",commit:"op-"+revision});
const put = id => ({op:"put",item:note(id),expected:[guard(id)]});
const move = ids => ({op:"move",expected:ids.map(guard),dx:0.5,dy:-1.25});
const command = body => ({...body,generation,operationId:"op-"+revision});
async function apply(body, repeat = false) {
  const write = command(body);
  const ack = await request(write);
  assert.ok(ack.ok && !ack.duplicate);
  assert.equal(ack.revision, ++revision);
  if (repeat) {
    const replay = await request(write);
    assert.equal(replay.revision,revision);
    assert.equal(replay.duplicate,true);
    duplicates++;
  }
  switch (body.op) {
    case "put": mirror.set(body.item.id,{...body.item,version:revision}); break;
    case "move":
      for (const {id} of body.expected) {
        const item = mirror.get(id);
        mirror.set(id,{...item,x:item.x+body.dx,y:item.y+body.dy,commit:write.operationId,version:revision});
      }
      break;
    case "delete": mirror.delete(body.itemId); break;
    case "batch":
      for (const id of body.removeIds) mirror.delete(id);
      for (const item of body.upserts) mirror.set(item.id,{...item,version:revision});
      break;
    case "clear": mirror.clear(); generation++; break;
    case "title": title = body.title; break;
    case "settings": limit = body.limit; break;
    default: assert.fail("Missing reference operation");
  }
}
await apply(put("one"));
await apply(put("two"));
await all();
for (let i = 1; i <= 33; i++) {
  await apply(move(i % 2 ? ["one","two"] : ["two"]));
  if (i === 32) assert.equal((await receive(peers[1])).patch.moves.length,32);
}
const fallback = await receive(peers[2]);
assert.ok(!fallback.patch && !fallback.full);
assert.equal(fallback.items.length,2);
await all();

// Fail after the upsert, receipt and revision write, inside the same transaction.
const batch = {op:"batch",upserts:[note("three")],removeIds:["one"],expected:[guard("one"),guard("three")]};
const exec = (sql,...values) => db.prepare(sql).bind(...values).run();
await exec("CREATE TRIGGER abort_test BEFORE UPDATE OF deleted ON items WHEN OLD.id='one' AND NEW.deleted=1 BEGIN SELECT RAISE(ABORT,'fixture rollback'); END");
try {
  await request(command(batch),503);
  assert.equal((await snapshot()).room.revision,revision);
  assert.deepEqual(summary((await snapshot()).items),summary(mirror.values()));
  const receipt = await db.prepare("SELECT revision FROM board_operations WHERE room=? AND id=?")
    .bind(room,command(batch).operationId).first();
  assert.ok(!receipt);
} finally {
  await exec("DROP TRIGGER abort_test");
}
const stale = command(move(["one","two"]));
await apply(batch,true);
await request({...stale,operationId:"stale-group"},409);
await exec("UPDATE items SET deleted_at=1 WHERE room=? AND id='one'",room);
const repaired = await snapshot({cursor:revision-1,generation,heartbeat:true});
assert.equal(repaired.full,true);
assert.equal(repaired.room.min_revision,revision);
assert.deepEqual(summary(repaired.items),summary(mirror.values()));
await all();

let seed = 0x51ab71;
const pick = n => (seed = (Math.imul(1664525,seed)+1013904223)>>>0) % n;
for (let i=1; i<=480; i++) {
  const ids = [...mirror.keys()];
  const id = ids[pick(ids.length || 1)];
  const other = "item-"+pick(25);
  const choice = pick(10);
  let body;
  if (i%121 === 0) body = {op:"clear",expectedRevision:revision};
  else if (i%43 === 0) body = {op:"settings",previous:limit,limit:limit===3000?4000:3000};
  else if (i%31 === 0) body = {op:"title",previous:title,title:"Доска "+i};
  else if (!id || choice<4) body = put(other);
  else if (choice===4) body = {op:"delete",itemId:id,expected:[guard(id)]};
  else if (choice===5 && id!==other)
    body = {op:"batch",upserts:[note(other)],removeIds:[id],expected:[guard(other),guard(id)]};
  else body = move([...new Set([id,ids[pick(ids.length)]])]);
  await apply(body,i%11===0);
  if (body.previous!==undefined)
    await request({...command(body),operationId:"stale-"+i},409);
  for (const peer of peers) if (i%peer.period===0) await receive(peer);
}
await all();
assert.deepEqual(summary((await snapshot()).items),summary(mirror.values()));
assert.ok(compact > 100 && duplicates > 40);
console.log("PASS rollback, cleanup, 32/33 moves and 480 mixed edits", {deliveries,compact,duplicates});
