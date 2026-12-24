import test from "node:test";
import assert from "node:assert/strict";
import { sendWrite, withinReplayWindow } from "../lib/board-outbox.ts";
import { encodePacket, decodePacket, readBounded } from "../lib/board-wire.ts";
import { bufferUnits, planBuffer, MAX_BOARD_ITEMS, RESERVE_LIMIT } from "../lib/ink-buffer.ts";
import { firstCharacters } from "../lib/text-limits.ts";

const write = () => ({
  body: {operationId:"unique",generation:3,op:"title",title:"Проверка",previous:"До"},
  created: Date.now(),
});
const controller = () => new AbortController();

for (const status of [400,401,403,404,409,413,422]) {
  test("Do not replay permanent HTTP failure " + status, async t => {
    const f = t.mock.method(globalThis,"fetch", async () => Response.json({error:"failure"},{status}));
    const result = await sendWrite("test",write(), controller().signal, assert.fail);
    assert.equal(result.ok,false);
    assert.equal(!!result.expired,status===401);
    assert.equal(!!result.conflict,status===409);
    assert.equal(f.mock.callCount(),1);
  });
}

for (const [reason, first] of [
  ["network loss", () => {throw Error("disconnected");}],
  ["partial JSON", () => new Response('{"ok":true,')],
  ["missing revision", () => Response.json({ok:true})],
  ["negative revision", () => Response.json({ok:true,revision:-1})],
  ["unsafe revision", () => Response.json({ok:true,revision:2**53})],
  ["unconfirmed", () => Response.json({ok:false,revision:1})],
  ...[408,429,500,503].map(code => [code,()=>new Response(null,{status:code, headers:{"Retry-After":"2"}})]),
]) {
  test("Retry the same command on " + reason, async t => {
    const sent = [], delays = [];
    t.mock.method(globalThis, "setTimeout", (cb,ms) => {delays.push(ms);queueMicrotask(cb);});
    t.mock.method(globalThis, "fetch", async (url,{body}) => {
      sent.push([url,body]);
      return sent.length === 1 ? first() : Response.json({ok:true,revision:8});
    });
    let offline = 0;
    const result = await sendWrite("test",write(),controller().signal,()=>offline++);
    assert.deepEqual(result,{ok:true,revision:8});
    assert.equal(offline,1);
    assert.equal(sent.length,2);
    assert.deepEqual(sent[0],sent[1]);
    assert.equal(delays.length,1);
    assert.ok(delays[0] >= (typeof reason === "number" ? 2000 : 250));
  });
}

test("Recovery time window has both bounds even after a clock change", async t => {
  const now = 1777777777777;
  t.mock.method(Date, "now", () => now);
  const f = t.mock.method(globalThis,"fetch",async () => Response.json({ok:true,revision:6}));
  for (const [offset,ok] of [[0,true],[100,true],[-43199999,true],[-43200000,false],
    [86400000,false],[Infinity,false],[NaN,false]]) {
    const w = {...write(), created:now+offset};
    assert.equal(withinReplayWindow(w),ok,"clock offset "+offset);
    assert.equal((await sendWrite("test",w,controller().signal,assert.fail)).ok,ok);
  }
  assert.equal(f.mock.callCount(),3);
});

test("Cancel during a retry delay without resending", async t => {
  const c = controller();
  const f = t.mock.method(globalThis,"fetch",async () => new Response(null,{status:503}));
  const result = await sendWrite("test",write(),c.signal,()=>queueMicrotask(()=>c.abort()));
  assert.deepEqual(result,{ok:false,stopped:true});
  assert.equal(f.mock.callCount(),1);
  assert.deepEqual(await sendWrite("test",write(),c.signal,assert.fail),{ok:false,stopped:true});
  assert.equal(f.mock.callCount(),1);
});

for (const field of ["items","upserts"]) {
  test(field + " mixed widths, pressure and Unicode survive transport, reject every truncated prefix", () => {
    const items = [
      {id:"1",kind:"stroke",points:[[13,2.25,.5],[.5,7,.5]]},
      {id:"2",kind:"stroke",points:[[Math.PI,1/3,.5]]},
      {id:"3",kind:"stroke",points:[[1,2,.3]]},
      {id:"4",kind:"text",text:"Ё😃"},
    ];
    const raw = encodePacket({revision:3},field,items);
    assert.deepEqual(decodePacket(raw,field),{revision:3,[field]:items});
    for(let n=0;n<raw.byteLength;n++) assert.throws(()=>decodePacket(raw.slice(0,n),field));
    const extra = new Uint8Array(raw.byteLength+1);
    extra.set(new Uint8Array(raw));
    assert.throws(()=>decodePacket(extra.buffer,field));
    for (const bad of [Infinity,-Infinity,NaN]) {
      new DataView(raw).setFloat64(raw.byteLength-8,bad,true);
      assert.throws(()=>decodePacket(raw,field));
    }
  });
}

test("Bounded streaming reads count actual bytes and cancel on overflow", async () => {
  const bytes = new TextEncoder().encode("🌱Привет");
  for (const max of [bytes.length-1,bytes.length,bytes.length+1]) {
    let cancelled = false, offset = 0;
    const body = new ReadableStream({
      pull(ctrl) {
        if (offset === bytes.length) ctrl.close();
        else ctrl.enqueue(bytes.slice(offset,++offset));
      },
      cancel() {cancelled = true;},
    },{highWaterMark:0});
    const result = await readBounded({body},max);
    assert.equal(cancelled, max < bytes.length);
    if (cancelled) assert.equal(result,null);
    else assert.deepEqual(new Uint8Array(result),bytes);
    assert.equal(body.locked,false);
  }
});

test("Characters and buffer costs agree across surrogate pairs", () => {
  const input = "A😃Я🌱э🚀".repeat(520);
  for(const max of [0,1,2,27,28,79,80,2999,3000,3120]) {
    const text = firstCharacters(input,max);
    assert.equal(text,[...input].slice(0,max).join(""));
    assert.equal(bufferUnits({kind:"note",text}),Math.max(1,max));
    assert.equal(bufferUnits({kind:"text",text}),Math.max(1,max));
  }
  for(const kind of ["shape","image","fill"]) assert.equal(bufferUnits({kind}),50);
  assert.equal(bufferUnits({kind:"stroke",points:Array(250)}),250);
});

test("FIFO ties, reserve and restoration in 2000 deterministic board states", () => {
  let seed = 9001;
  const next = n => ((seed = (Math.imul(seed,1664525)+1013904223)>>>0) % n);
  for(let iteration=0; iteration<2000; iteration++) {
    const limit = 2000+next(10000);
    const entries = Array.from({length:1+next(59)},(_,i) => ({
      id:String(i),created:next(8),points:1+next(1500)
    }));
    const plan = planBuffer(entries,limit,false,2);
    // Reference model adds newest first, breaking ties in reverse insertion order.
    const fifo = entries.slice().sort((a,b)=>a.created-b.created).reverse();
    const take = capacity => {
      const items = [];
      while(fifo.length && fifo[0].points<=capacity) {
        capacity -= fifo[0].points;
        items.push(fifo.shift());
      }
      return items;
    };
    const live = take(limit), hidden = take(RESERVE_LIMIT);
    assert.deepEqual(new Set(plan.hide),new Set(hidden.map(e=>e.id)));
    assert.deepEqual(new Set(plan.purge),new Set(fifo.map(e=>e.id)));
    const kept = [...live,...hidden.map(e=>({...e,reservedAt:2}))].sort((a,b)=>Number(a.id)-Number(b.id));
    const empty = {hide:[],purge:[],restore:[]};
    assert.deepEqual(planBuffer(kept,limit,false,3),empty);
    assert.deepEqual(planBuffer(kept,limit+RESERVE_LIMIT,false,3),empty);
    const again = planBuffer(kept,limit+RESERVE_LIMIT,true,3);
    assert.deepEqual(again,{...empty,restore:hidden.map(e=>e.id)});
  }
});

test("Maximum object count applies on restore, newest indivisible object survives", () => {
  const entries = Array.from({length:MAX_BOARD_ITEMS+2},(_,i)=>({id:String(i),points:1,created:1}));
  const plan = planBuffer(entries,40000,false,1);
  assert.deepEqual(plan.hide,["0","1"]);
  const reserved = entries.map((e,i)=>i<2?{...e,reservedAt:1}:e);
  assert.deepEqual(planBuffer(reserved,80000,true,2).restore,[]);
  assert.deepEqual(planBuffer(reserved.slice(0,-1),80000,true,2).restore,["1"]);
  assert.deepEqual(planBuffer([{id:"s",points:16000,created:1}],2000,false,2).purge,[]);
});

test("Cascading construction references with two parents never leave orphans", () => {
  const objects = [
    {id:"source",points:50,created:1},
    {id:"peer",points:50,created:2},
    {id:"child",points:50,created:3,parents:["source","peer"]},
    {id:"leaf",points:50,created:4,parents:["child"]},
    {id:"latest",points:1900,created:5},
  ];
  const plan = planBuffer(objects,2000,false,8);
  assert.deepEqual(plan.hide,["source","child","leaf"]);
  const held = objects.map(e=>plan.hide.includes(e.id)?{...e,reservedAt:8}:e);
  assert.deepEqual(planBuffer(held,2100,true,9).restore.sort(),plan.hide.sort());
  assert.deepEqual(planBuffer(held.slice(1),2100,true,9).purge.sort(),["child","leaf"]);
});
