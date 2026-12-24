import test from "node:test";
import assert from "node:assert/strict";
import {RealtimeInk} from "../lib/realtime.ts";

function fixture(factory) {
  const connections = [], updates = [], signals = [], drags = [];
  const build = () => {
    const sent = [];
    const channel = {readyState:"open", bufferedAmount:0, send:value=>sent.push(value)};
    const pc = {
      channel, sent, candidates:[],
      createDataChannel:()=>channel,
      async createOffer(){return {type:"offer",sdp:"offer"};},
      async createAnswer(){return {type:"answer",sdp:"answer"};},
      async setLocalDescription(d){this.localDescription=d;},
      async setRemoteDescription(d){this.remoteDescription=d;},
      async addIceCandidate(c){this.candidates.push(c);},
      close(){this.closed=true;},
    };
    connections.push(pc);
    return pc;
  };
  const noop = ()=>{};
  const rtc = new RealtimeInk("b",p=>signals.push(p),noop,noop,noop,r=>updates.push(r),factory ?? build);
  rtc.onDrag = (_,p)=>drags.push(p.seq);
  return {rtc, connections, updates, signals, drags};
}
const tick = ()=>new Promise(resolve => setImmediate(resolve));
const drag = seq => ({type:"drag", ids:["id"], seq, base:1, generation:0, dx:1,dy:-2});
const deliver = (pc,packet) => pc.channel.onmessage({data:JSON.stringify(packet)});

test("Blocked RTC constructor does not interrupt board synchronization", () => {
  const {rtc} = fixture(()=>{throw Error("Unavailable");});
  assert.doesNotThrow(()=>rtc.syncPeers(["c","d"]));
  assert.equal(rtc.isConnected("c"),false);
  rtc.dispose();
});

test("Failure opening a data channel closes the failed connection", () => {
  let closed = false;
  const {rtc} = fixture(()=>({
    createDataChannel(){throw Error("Cannot open channel");}, close(){closed=true;}
  }));
  assert.doesNotThrow(()=>rtc.syncPeers(["c"]));
  assert.equal(closed,true);
  assert.equal(rtc.isConnected("c"),false);
  rtc.dispose();
});

test("Removed participants cannot emit late offers, cursors or revision notifications",async () => {
  const {rtc,connections,signals,updates,drags} = fixture();
  rtc.syncPeers(["c"]);
  const pc=connections[0];
  rtc.syncPeers([]);
  await tick();
  pc.onicecandidate({candidate:{toJSON:()=>({})}});
  deliver(pc,{type:"saved",revision:8});
  deliver(pc,drag(1));
  assert.deepEqual({signals,updates,drags},{signals:[],updates:[],drags:[]});
  assert.ok(pc.closed);
  rtc.dispose();
});

test("Stale callbacks after disposal do not restart synchronization",async () => {
  const {rtc,connections,updates,signals} = fixture();
  rtc.syncPeers(["c"]);
  rtc.dispose();
  await tick();
  const pc=connections[0];
  deliver(pc,{type:"saved",revision:42});
  pc.onicecandidate({candidate:{toJSON:()=>({})}});
  assert.deepEqual({updates,signals},{updates:[],signals:[]});
});

test("A fresh connection can restart the drag sequence, old packets cannot override it", () => {
  const {rtc,connections,drags} = fixture();
  rtc.syncPeers(["c"]);
  deliver(connections[0],drag(8));
  deliver(connections[0],drag(7));
  rtc.syncPeers([]);
  rtc.syncPeers(["c"]);
  deliver(connections[1],drag(1));
  deliver(connections[0],drag(9));
  deliver(connections[1],drag(2));
  assert.deepEqual(drags,[8,1,2]);
  rtc.dispose();
});

test("Early ICE, repeated offers, replacement and delayed previous-session messages",async () => {
  const {rtc,connections,signals,updates} = fixture();
  const offer = session => rtc.receiveSignal("a",{type:"offer",session,sdp:"candidate-free"});
  const candidate = {candidate:"test"};
  await rtc.receiveSignal("a",{type:"candidate",session:"one",candidate});
  await offer("one");
  await offer("one");
  assert.equal(connections.length,1);
  assert.deepEqual(connections[0].candidates,[candidate]);
  assert.equal(signals.length,1);
  connections[0].ondatachannel({channel:connections[0].channel});
  await offer("two");
  assert.ok(connections[0].closed);
  connections[1].ondatachannel({channel:connections[1].channel});
  deliver(connections[0],{type:"saved",revision:9});
  deliver(connections[1],{type:"saved",revision:10});
  assert.deepEqual(updates,[10]);
  rtc.dispose();
});

test("A backed-up channel only needs the newest revision upon drain", () => {
  const {rtc,connections} = fixture();
  rtc.syncPeers(["c"]);
  const {channel,sent} = connections[0];
  channel.bufferedAmount = 500000;
  for (const n of [21,24,23]) rtc.saved(n);
  assert.equal(sent.length,0);
  channel.bufferedAmount=0;
  channel.onbufferedamountlow();
  channel.onbufferedamountlow();
  assert.deepEqual(sent.map(s=>JSON.parse(s)),[{type:"saved",revision:24}]);
  rtc.dispose();
});
