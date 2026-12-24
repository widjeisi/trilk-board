import test from "node:test";
import assert from "node:assert/strict";
import { startRoomSession } from "../lib/room-session.ts";
import { BoardDocument } from "../lib/board-document.ts";

const tick = () => new Promise(resolve=>setImmediate(resolve));
const snapshot = (revision,extra={}) => ({room:{id:"test",generation:1,revision},items:[],
  full:false,base:revision-1,protocol:4,events:true,people:[],signals:[],...extra});
function createSession(t) {
  const requests=[],sockets=[],events=[];
  const saved={document:globalThis.document,location:globalThis.location,WebSocket:globalThis.WebSocket};
  globalThis.document=new EventTarget();
  globalThis.location={href:"https://localhost/"};
  t.mock.timers.enable({apis:["Date","setTimeout"],now:50000});
  globalThis.WebSocket=class {
    constructor(url){this.url=url.href;sockets.push(this);}
    readyState=1;
    close(){this.readyState=3;this.onclose?.();}
    push(data){this.onmessage({data:new TextEncoder().encode(JSON.stringify(data)).buffer});}
  };
  t.mock.method(globalThis,"fetch",(_,options)=>new Promise((resolve,reject)=>{
    requests.push({body:JSON.parse(options.body),signal:options.signal,
      reply:async (data,status=200)=>{resolve(Response.json(data,{status}));await tick();},
      fail:async ()=>{reject(Error("offline"));await tick();}});
  }));
  const doc = new BoardDocument();
  const items = new Map();
  let cursor=-1;
  const session=startRoomSession({
    room:"test",state:()=>({client:"reader",cursor,name:"А",generation:1}),
    users:()=>({count:1,linking:false}),
    capture:()=>d=>{
      const updates=d.patch?doc.expand(d.patch,cursor,d.room.revision,1):d.items;
      if(!updates) return false;
      doc.merge(items,updates,d.full,()=>true,()=>{});
      cursor=d.room.revision;
      events.push("merged:"+cursor);
      return true;
    },
    receive:async()=>{}, presence:()=>events.push("presence"),
    status:ok=>events.push(ok?"online":"offline"),
    expired:()=>events.push("expired"),missing:()=>events.push("missing"),
    reset:()=>{cursor=-1;events.push("reset");},
  });
  t.after(()=>{session.dispose();Object.assign(globalThis,saved);});
  const advance=async ms=>{t.mock.timers.tick(ms);await tick();};
  const connect=async()=>{
    await requests.shift().reply(snapshot(3,{full:true,items:[{id:"a",x:1,y:4,version:3,deleted:0}]}));
    assert.equal(sockets.length,1);
    assert.equal(sockets[0].url,"wss://localhost/api/board/test/events");
    return sockets[0];
  };
  return {requests,sockets,events,session,items,connect,advance};
}

for(const status of [401,404,503,200]) {
  test("Late HTTP "+status+" after leaving a board must not change the next session",async t=>{
    const {requests,session,events,advance}=createSession(t);
    const awaiting=requests.shift();
    session.dispose();
    assert.ok(awaiting.signal.aborted);
    await awaiting.reply(snapshot(3),status);
    document.dispatchEvent(new Event("visibilitychange"));
    session.now();
    await advance(20000);
    assert.deepEqual(events,[]);
    assert.equal(requests.length,0);
  });
}

test("Active unauthorized response expires once and stops polling",async t=>{
  const {requests,session,events,advance}=createSession(t);
  await requests.shift().reply({},401);
  session.now();
  await advance(30000);
  assert.deepEqual(events,["expired"]);
  assert.equal(requests.length,0);
});

test("Missing room reports the reason, retries after backoff and recovers",async t=>{
  const {requests,events,advance}=createSession(t);
  await requests.shift().reply({},404);
  assert.deepEqual(events,["missing","offline"]);
  await advance(499);
  assert.equal(requests.length,0);
  await advance(251);
  await requests.shift().reply(snapshot(4,{full:true}));
  assert.equal(events.at(-1),"online");
});

test("Failed delivery retains signal ordering across the 24-message boundary",async t=>{
  const {requests,session,advance}=createSession(t);
  for(let i=0;i<39;i++) session.signal({key:"s"+i,to:"writer",payload:{type:"offer",session:"a"}});
  await requests.shift().reply(snapshot(1));
  await advance(1);
  const first=requests.shift();
  assert.equal(first.body.signals.length,24);
  await first.fail();
  await advance(750);
  const retry=requests.shift();
  assert.deepEqual(retry.body.signals,first.body.signals);
  await retry.reply(snapshot(2));
  await advance(1);
  const next=requests.shift();
  assert.deepEqual(next.body.signals.map(s=>s.key),Array.from({length:15},(_,i)=>"s"+(i+24)));
  await next.reply(snapshot(3));
  session.now();
  assert.deepEqual(requests.shift().body.signals,[]);
});

test("A closed socket cannot publish delayed moves after fallback or reconnection",async t=>{
  const {connect,requests,events,sockets,advance}=createSession(t);
  const old=await connect();
  old.close();
  old.push(snapshot(4));
  await requests.shift().reply(snapshot(4));
  assert.equal(sockets.length,1);
  await advance(3001);
  await requests.shift().reply(snapshot(5));
  assert.equal(sockets.length,2);
  old.push(snapshot(6));
  old.onclose();
  assert.equal(requests.length,0);
  sockets[1].push(snapshot(6));
  assert.deepEqual(events.filter(e=>e.startsWith("merged")),["merged:3","merged:4","merged:5","merged:6"]);
});

for(const via of ["socket","http"]) {
  test("Malformed movement via "+via+" forces a full reload without advancing the cursor",async t=>{
    const {connect,requests,events,session,items,advance}=createSession(t);
    const ws=await connect();
    const bad=snapshot(4,{patch:{base:3,generation:1,moves:[null]}});
    if(via==="socket") ws.push(bad);
    else {
      session.now();
      await requests.shift().reply(bad);
      await advance(1);
    }
    assert.ok(events.includes("reset"));
    assert.equal(items.get("a").x,1);
    const reload=requests.shift();
    assert.equal(reload.body.cursor,-1);
    await reload.reply(snapshot(5,{full:true,items:[{id:"b",x:30,y:1,version:5,deleted:0}]}));
    assert.deepEqual([...items.keys()],["b"]);
    assert.deepEqual(events.filter(e=>e.startsWith("merged")),["merged:3","merged:5"]);
  });
}

test("Visibility, repeated revision hints and stale revisions do not multiply requests",async t=>{
  const {connect,requests,advance}=createSession(t);
  const ws=await connect();
  document.hidden=true;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(requests.length,0);
  document.hidden=false;
  document.dispatchEvent(new Event("visibilitychange"));
  await requests.shift().reply(snapshot(3));
  for (const revision of [3,2,4,4,4,3]) ws.onmessage({data:JSON.stringify({revision})});
  assert.equal(requests.length,1);
  await requests.shift().reply(snapshot(4));
  await advance(1);
  assert.equal(requests.length,0);
});
