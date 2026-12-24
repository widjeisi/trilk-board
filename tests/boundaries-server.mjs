// Runs only inside the in-memory server harness, never against a shared board.
import assert from "node:assert/strict";
import { authorizeTestFetch, clearTestBoard } from "./authorized-fetch.mjs";
import { BOARD_WIRE, encodePacket, readSync } from "../lib/board-wire.ts";
import { BoardDocument } from "../lib/board-document.ts";

assert.ok(globalThis.testEnv?.DB);
const origin = process.env.TEST_ORIGIN;
await authorizeTestFetch(origin);
const create = async () => {
  const r = await fetch(origin+"/api/rooms",{method:"POST"});
  assert.equal(r.status,201);
  return origin+"/api/board/"+(await r.json()).id;
};
const url = await create();
await clearTestBoard(url);
const send = (body, path = url, type = "application/json") => fetch(path,{
  method:"POST", headers:{"Content-Type":type, Accept:BOARD_WIRE},
  body: body instanceof ArrayBuffer || typeof body==="string" ? body : JSON.stringify(body),
});
const command = async (body, status = 200) => {
  const r = await send(body);
  assert.equal(r.status,status,body.op);
  return readSync(r);
};
const sync = (cursor=-1, extra={}) => command({op:"sync", client:"viewer", protocol:4, heartbeat:false, cursor, ...extra});
const make = (id,text=id) => ({id,kind:"note",text,color:"#eee7fa",size:17,x:50,y:70,w:215,h:192});
const original = await sync();
const failures = [];
const check = (value, label) => { if(!value) failures.push(label); };
for (const runs of [[], [[1,1]], [[2,1],[4,0]], [[1,8],[4,0]], [[3,1],[1,0],[4,1]], [[5,0]], [[4,"bold"]]]) {
  const item = {...make("bad-runs","A😊B"), align:"left", runs};
  const r = await send({op:"put",item});
  check(r.status===400,"invalid formatting "+JSON.stringify(runs)+" received "+r.status);
}
for (const client of [null,undefined,{},[],true,12,"","white space","a".repeat(81)]) {
  const r = await send({op:"sync", client});
  check(r.status===400,"client "+JSON.stringify(client)+" received "+r.status);
}
for(const cmd of [
  {}, null, [], "{", "", {op:"settings",limit:1999}, {op:"settings",limit:100001}, {op:"settings",limit:2000.5},
  {op:"title",title:"\n "},{op:"put",item:null},{op:"put",item:{...make("bad"),x:null}},
  {op:"move",operationId:"move",expected:[],dx:0,dy:0},
  {op:"batch",operationId:"bad",upserts:[make("a"),make("a")],removeIds:[],expected:[]},
  {op:"batch",operationId:"empty",upserts:[],removeIds:[],expected:[]},
]) {
  const r=await send(cmd);
  check(r.status===400,"invalid "+JSON.stringify(cmd)+" received "+r.status);
}
for (const [path,bytes] of [[url,1048576],[url+"/stroke",16384*8+4096]]) {
  const r=await send("я".repeat(bytes/2+1),path);
  check(r.status===413,"byte limit "+path.slice(url.length)+" received "+r.status);
}
const raw=encodePacket({op:"batch",operationId:"binary",removeIds:[],expected:[{id:"x",exists:false}]},"upserts",
  [{...make("x"),kind:"stroke",points:[[1,2,0.5],[3,4,0.5]]}]);
for(const bytes of [raw.slice(0,4),raw.slice(0,-1),raw.slice(0,8)]) {
  assert.equal((await send(bytes,url,BOARD_WIRE)).status,400);
}
assert.equal((await sync()).room.revision, original.room.revision);
// An invalid presence update should neither break sync nor shadow a valid
// signal for another member of the same room.
const signal = {key:"event1",to:"peer1",payload:{type:"offer",session:"test",sdp:"fixture"}};
const signals = [
  { ...signal,key:undefined }, { ...signal,key:true }, { ...signal,key:"event2",to:null },
  { ...signal,key:"event3",payload:{type:"answer"} }, signal,signal,
];
const delivery = await send({op:"sync",client:"speaker",color:["#abcdef"],signals});
check(delivery.status===200,"malformed presence interrupted valid sync "+delivery.status);
const receiver = await sync(-1,{client:"peer1"});
check(receiver.signals.length===1 && receiver.signals[0].payload.session==="test","signals missing or duplicated");
check((await sync(-1,{client:"different"})).signals.length===0,"unexpected recipient");
if(receiver.signals.length) assert.equal((await sync(-1,{client:"peer1",signal_cursor:receiver.signals.at(-1).seq})).signals.length,0);
const tooLarge = await send({password:"я".repeat(260)},origin+"/api/access");
check(tooLarge.status===413,"access byte limit "+tooLarge.status);
const title="а".repeat(79)+"😀", name="б".repeat(27)+"😀";
await command({op:"title",title});
const people=await sync(-1,{client:"speaker",name,heartbeat:true});
check(people.room.title===title,"80 character title split");
check(people.people.find(p=>p.id==="speaker")?.name===name,"28 character name split");
const text="в".repeat(2999)+"😀";
const put={op:"put",operationId:"first",item:make("s",text),expected:[{id:"s",exists:false}]};
const receipts=await Promise.all(Array.from({length:12},()=>command(put)));
assert.equal(new Set(receipts.map(x=>x.revision)).size,1);
assert.equal(receipts.filter(x=>!x.duplicate).length,1);
const base=await sync();
check(base.items[0].text===text,"3000 character note split");
await command({...put,item:make("s","different")},409);
await command({op:"put",item:make("too-long","a".repeat(3001))},400);
const a=await sync();
const {generation}=a.room;
const id="s",delta={op:"move",generation,dx:2,dy:-3};
const expected = [{id,exists:true,version:a.items.find(i=>i.id===id).version}];
const races=await Promise.all(["move-a","move-b"].map(operationId=>send({...delta,operationId,expected})));
assert.deepEqual(races.map(r=>r.status).sort(),[200,409]);
const winner=await sync(a.room.revision,{generation});
assert.equal(winner.patch.moves.length,1);
const doc=new BoardDocument();
const model=new Map();
doc.merge(model,a.items,true,()=>true,()=>{});
const changes=doc.expand(winner.patch,a.room.revision,winner.room.revision,generation);
assert.equal(changes[0].x,52);
assert.equal(changes[0].y,67);
const latest=await sync();
for(const [cursor,gen] of [[latest.room.revision+10,generation],[latest.room.revision,generation-1],[-1,generation]]){
  const data=await sync(cursor,{generation:gen});
  assert.equal(data.full,true);
  check(!data.items.some(i=>i.deleted), "full snapshot contains tombstones, generation "+gen);
  assert.deepEqual(data.items.filter(i=>!i.deleted),latest.items);
}
await command({op:"clear",generation,operationId:"stale",expectedRevision:a.room.revision},409);
assert.deepEqual((await sync()).items,latest.items);
await command({op:"clear",generation,operationId:"clear",expectedRevision:latest.room.revision});
await command({...put,operationId:"late",generation},409);
assert.equal((await command(put)).duplicate,true);
assert.equal((await sync()).items.length,0);
assert.deepEqual(failures,[]);
console.log("PASS request limits, Unicode, 12 duplicate deliveries, concurrent moves, full sync, clear and stale replay");
