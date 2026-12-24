// Exercise failures in the temporary bucket and real cleanup queries under a controllable clock.
import assert from "node:assert/strict";
import { authorizeTestFetch, clearTestBoard } from "./authorized-fetch.mjs";

assert.ok(globalThis.testEnv?.DB);
const {DB,BUCKET} = globalThis.testEnv;
const origin = process.env.TEST_ORIGIN;
await authorizeTestFetch(origin);
const room = (await (await fetch(origin+"/api/rooms",{method:"POST"})).json()).id;
const url = origin+"/api/board/"+room;
await clearTestBoard(url);
const put = async body => {
  const r = await fetch(url,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
  assert.equal(r.status,200);
  return r.json();
};
const snapshot = ()=>put({op:"sync",protocol:4,client:"viewer",cursor:-1,heartbeat:true});
const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=","base64");
const upload = async (status=201)=>{
  const r=await fetch(url+"/assets",{method:"POST",headers:{"Content-Type":"image/png"},body:bytes});
  assert.equal(r.status,status);
  return (await r.json()).id;
};
const find = id=>DB.prepare("SELECT pending,orphaned_at FROM assets WHERE room=? AND id=?").bind(room,id).first();
const key = id=>room+"/"+id;
const get = id=>fetch(url+"/assets/"+id);
const realTime = Date.now;
let now = Date.now();
const remove = BUCKET.delete;
try {
  Date.now=()=>now;
  const kept=await upload();
  const stale=[await upload(),await upload()];
  const image={kind:"image",id:"picture",assetId:kept,w:130,h:110,x:10,y:20,size:1,color:"#113355"};
  await put({op:"put",item:image});
  await put({op:"settings",limit:2000});
  await put({op:"put",item:{kind:"note",id:"large",text:"ы".repeat(2000),x:1,y:1,w:215,h:192,size:17,color:"#fff6d9"}});
  assert.equal((await snapshot()).room.reserve_units,50);
  assert.equal((await find(kept)).orphaned_at,null);
  now+=86400000;
  await upload();
  for (const id of stale) assert.equal((await get(id)).status,200);
  now++;
  let attempted;
  BUCKET.delete=async keys=>{
    attempted=keys;
    await remove(keys[0]);
    throw Error("Interrupted multi-file cleanup");
  };
  await upload(503);
  assert.deepEqual([...attempted].sort(),stale.map(key).sort());
  for (const id of stale) {
    assert.equal((await find(id)).pending,2);
    assert.equal((await get(id)).status,404);
  }
  assert.equal((await get(kept)).status,200);
  BUCKET.delete=remove;
  await upload();
  for(const id of stale) {
    assert.ok(!await find(id));
    assert.equal(await BUCKET.get(key(id)),null);
  }
  await put({op:"settings",limit:3000});
  const restored=await snapshot();
  assert.equal(restored.room.reserve_units,0);
  assert.equal(restored.items.find(i=>i.id==="picture").assetId,kept);
  assert.deepEqual(Buffer.from(await (await get(kept)).arrayBuffer()),bytes);
  console.log("PASS partial file cleanup, 24-hour grace period and image recovery from reserve");

  // Lose the connection after writing bytes but before acknowledging a new file.
  const store=BUCKET.put;
  let interrupted;
  try {
    BUCKET.put=async (k,data)=>{
      interrupted=k;
      await store(k,data);
      throw Error("Write acknowledged too late");
    };
    await upload(503);
  } finally {
    BUCKET.put=store;
  }
  assert.ok(interrupted);
  assert.equal(await BUCKET.get(interrupted),null);
  assert.ok(!await find(interrupted.split("/")[1]));
  const next=await upload();
  assert.equal((await get(next)).status,200);
  assert.equal((await get(kept)).status,200);
  console.log("PASS interrupted upload releases bytes and quota without affecting other files");
} finally {
  Date.now=realTime;
  BUCKET.delete=remove;
}
