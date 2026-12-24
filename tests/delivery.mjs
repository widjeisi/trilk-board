import test from "node:test";
import assert from "node:assert/strict";
import { BoardDocument } from "../lib/board-document.ts";
import { RoomCursors } from "../lib/room-cursors.ts";
import { exportDraft, clearTickets, readTicket } from "../lib/board-drafts.ts";
import { encodeStroke, StrokeAssembler, strokeFrames, MAX_STROKE_POINTS } from "../lib/stroke-codec.ts";

const stroke = (id,n=5000) => ({id,kind:"stroke",color:"#2d50ff",x:4,y:-12,size:3,
  points:Array.from({length:n},(_,i)=>[i,-i,0.5])});
const frames = (id,seq=1) => strokeFrames(encodeStroke(stroke(id)),seq);
const base = {id:"a",x:5,y:6,commit:"first",version:1,deleted:0};
const good = {operationId:"next",ids:["a"],dx:4,dy:-8};
const packet = moves=>({base:1,generation:2,moves});
const setup = () => {
  const doc = new BoardDocument();
  const items = new Map();
  doc.merge(items,[base],true,()=>true,assert.fail);
  return {doc,items};
};
for (const [name,bad] of [
  ["missing motion log",undefined],["null motion", [null]],["incomplete header",{}],
  ["missing IDs",[{...good,ids:null}]],["string IDs",[{...good,ids:"a"}]],
  ["empty IDs",[{...good,ids:[]}]],["repeated target",[{...good,ids:["a","a"]}]],
  ["non-string operation",[{...good,operationId:42}]],["empty operation",[{...good,operationId:""}]],
  ["non-number delta",[{...good,dx:"1"}]],["non-finite delta",[{...good,dy:Infinity}]],
  ["coordinate overflow",[{...good,dx:9999995}]],["delta overflow",[{...good,dy:-10000000}]],
  ["partial move log",[good,{...good,operationId:"bad",ids:["a","b"]}]],
]) {
  test("Reject entire movement patch on "+name,()=>{
    const {doc,items} = setup();
    assert.equal(doc.expand(packet(bad),1,1+(bad?.length??1),2),null);
    assert.deepEqual([...items.values()],[base]);
    assert.deepEqual(doc.expand(packet([good]),1,2,2),[{...base,x:9,y:-2,commit:"next",version:2}]);
  });
}

test("A remote deletion while a drag is pending is applied after release, even without a new update",()=>{
  const {doc,items} = setup();
  items.set("a",{...base,x:900});
  const deleted = [];
  const drop = (id,old)=>deleted.push([id,old.x]);
  assert.equal(doc.merge(items,[{id:"a",deleted:1,version:2}],false,()=>false,drop),false);
  assert.equal(doc.expand({...packet([good]),base:2},2,3,2),null);
  assert.equal(doc.merge(items,[],false,()=>true,drop),true);
  assert.equal(doc.merge(items,[],false,()=>true,drop),false);
  assert.deepEqual(deleted,[["a",900]]);
  assert.equal(items.size,0);
});

test("24 simultaneous transfers with the same sequence number, duplicated and out of order",()=>{
  const receiver = new StrokeAssembler();
  const senders = Array.from({length:24},(_,i)=>frames("ink-"+i,0xffffffff));
  const received = [];
  for(const index of [2,0,2,1,0,1,2]) {
    for(const [i,chunks] of senders.entries()) {
      const result = receiver.receive("user-"+i,chunks[index],100);
      if(result) {
        assert.equal(result.transfer,0xffffffff);
        assert.equal(result.item.id,"ink-"+i);
        assert.deepEqual(result.item.points.at(-1),[4999,-4999,0.5]);
        received.push(result.item.id);
      }
    }
  }
  assert.equal(received.length,24);
  assert.equal(new Set(received).size,24);
});

test("Abandoned partial transfers expire, completed transfers have a separate replay window",()=>{
  const receiver = new StrokeAssembler();
  const chunks = frames("long");
  const deliver = (index,now)=>receiver.receive("peer",chunks[index],now);
  deliver(0,1);
  deliver(1,15002);
  assert.equal(deliver(2,15002),null);
  assert.equal(deliver(0,15002).item.id,"long");
  for(const index of [0,1,2]) assert.equal(deliver(index,45002),null);
  assert.equal([0,1,2].filter(i=>deliver(i,45003)).length,1);
  receiver.clear();
  assert.equal([1,2,0].filter(i=>deliver(i,45004)).length,1);
});

test("Full receive queue frees a slot on completion and clears the byte budget after timeout",()=>{
  const receiver = new StrokeAssembler();
  const chunks = frames("small");
  for(let i=0;i<33;i++) receiver.receive("p"+i,chunks[0],0);
  for(const part of chunks.slice(1)) assert.equal(receiver.receive("p32",part,1),null);
  assert.equal(chunks.slice(1).filter(c=>receiver.receive("p0",c,2)).length,1);
  for(const part of chunks.slice(1)) assert.equal(receiver.receive("p32",part,3),null);
  assert.equal(receiver.receive("p32",chunks[0],3).item.id,"small");
  const big = strokeFrames(encodeStroke(stroke("big",MAX_STROKE_POINTS)),1);
  for(let i=0;i<32;i++) receiver.receive("big"+i,big[0],16000);
  assert.equal(big.slice(1).filter(c=>receiver.receive("big31",c,16001)).length,0);
  assert.equal(big.filter(c=>receiver.receive("new",c,32000)).length,1);
});

test("Truncated or inconsistent frame headers cannot poison a valid transfer",()=>{
  const receiver = new StrokeAssembler();
  const chunks = frames("ok");
  for(let n=0;n<16;n++) assert.equal(receiver.receive("p",chunks[0].slice(0,n)),null);
  for(const [offset,value] of [[0,0],[8,15],[10,0],[12,0xffffffff]]) {
    const bad = chunks[0].slice(0);
    new DataView(bad).setUint16(offset,value,true);
    assert.equal(receiver.receive("p",bad),null);
  }
  assert.equal(chunks.filter(c=>receiver.receive("p",c)).length,1);
});

test("Draft archive retains the exact damaged bytes and valid entries on either side",()=>{
  const item = stroke("x",10);
  const packed = encodeStroke(item);
  const entry = {body:{operationId:"abc",op:"put"},created:7,packed};
  const broken = packed.slice(0,19);
  const result = [entry,{...entry,packed:broken},entry,{...entry,packed:undefined}].map(exportDraft);
  for(const i of [0,2]) assert.deepEqual(result[i].command.item.points,item.points);
  assert.ok(result[1].failure);
  assert.deepEqual(result[1].packedBytes,[...new Uint8Array(broken)]);
  assert.deepEqual(result[3].command,entry.body);
});

test("Recovery tickets are room-specific and optional when storage is disabled",t=>{
  const storage = {"trilk-recovery:a":"A","trilk-recovery:b":"B",appearance:"unchanged",
    getItem(k){return this[k];},removeItem(k){delete this[k];}};
  globalThis.sessionStorage=storage;
  t.after(()=>{delete globalThis.sessionStorage;});
  assert.equal(readTicket("a"),"A");
  clearTickets();
  for(const id of ["a","b"]) assert.equal(readTicket(id),undefined);
  assert.equal(storage.appearance,"unchanged");
  Object.defineProperty(globalThis,"sessionStorage",{configurable:true,get(){throw Error("denied");}});
  assert.equal(readTicket("a"),undefined);
  assert.doesNotThrow(clearTickets);
});

test("10,000 cursor updates cause one frame, temporary positions expire and unsubscribe works",t=>{
  const frames = new Map();
  let clock=1000, index=0;
  t.mock.method(Date,"now",()=>clock);
  globalThis.requestAnimationFrame = cb=>{frames.set(++index,cb);return index;};
  globalThis.cancelAnimationFrame = id=>frames.delete(id);
  t.after(()=>{delete globalThis.requestAnimationFrame;delete globalThis.cancelAnimationFrame;});
  const cursors=new RoomCursors();
  const people=[{id:"u",name:"А",x:2,y:3,color:"#111111"}];
  const seen=[];
  cursors.sync(people);
  const stop=cursors.subscribe(()=>seen.push(cursors.read()));
  for(let i=0;i<10000;i++) cursors.move("u",i,i+1);
  assert.equal(frames.size,1);
  cursors.sync(people);
  assert.equal(seen.length,0);
  frames.get(1)();
  frames.clear();
  assert.deepEqual(seen[0],[{...people[0],x:9999,y:10000}]);
  clock+=4999;
  cursors.sync(people);
  assert.equal(seen.length,1);
  clock++;
  cursors.sync(people);
  assert.deepEqual(seen[1],people);
  stop();
  cursors.sync([]);
  cursors.move("u",2,3);
  cursors.clear();
  assert.equal(seen.length,2);
  assert.equal(frames.size,0);
  assert.deepEqual(cursors.read(),[]);
});
