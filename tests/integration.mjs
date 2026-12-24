import {authorizeTestFetch,clearTestBoard} from './authorized-fetch.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {encodeStroke,STROKE_MIME} from '../lib/stroke-codec.ts';
import {GEO_TYPES,ANNOTATION_TYPES,isTriangleTool,makeGeometry,resolveGeometry,sub,dot,cross} from '../lib/geometry.ts';
const origin=process.env.TEST_ORIGIN||'http://127.0.0.1:5173';
await authorizeTestFetch(origin);
async function post(path,body){const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const d=await r.json();assert.equal(r.ok,true,JSON.stringify(d));return d;}
const {id}=await post('/api/rooms',{}),path='/api/board/'+id;
const sync=(client,cursor=-1,extra={})=>post(path,{op:'sync',client,name:client,color:'#2d50ff',cursor,...extra});
let a=await sync('tester-a');assert.equal(a.items.filter(i=>!i.deleted).length,10);assert.equal(a.full,true);assert.equal(a.room.ink_limit,40000);
assert.equal(a.room.title,'Новая доска');
assert.ok(a.items.every(i=>i.created<=a.room.created),"Welcome strokes cannot be newer than the first user stroke");
await post(path,{op:'settings',limit:2000});
const stroke=(id,length)=>({id,kind:'stroke',x:0,y:0,color:'#2d50ff',size:3,points:Array.from({length},(_,i)=>[i*.1,20+Math.sin(i/10)*20,.2+(i%7)/10])});
await Promise.all([post(path,{op:'put',item:stroke('stroke-a',1200)}),post(path,{op:'put',item:stroke('stroke-b',1200)})]);
let b=await sync('tester-b');assert.equal(b.people.length,2);assert.ok(b.items.some(i=>i.id==='stroke-a'));assert.ok(b.items.some(i=>i.id==='stroke-b'));
const strokes=b.items.filter(i=>i.kind==='stroke'&&!i.deleted);assert.equal(strokes.length,1);
assert.ok(['stroke-a','stroke-b'].includes(strokes[0].id));
assert.equal(b.items.filter(i=>['stroke-a','stroke-b'].includes(i.id)&&i.deleted).length,1);
assert.ok(b.items.every(i=>!i.fading));assert.equal(b.items.find(i=>i.id==='note-1').deleted,1);
const rev=b.room.revision;
const signal={key:crypto.randomUUID(),to:'tester-b',payload:{type:'offer',session:crypto.randomUUID(),sdp:'v=0'}};
await sync('tester-a',rev,{signals:[signal]});let inbox=await sync('tester-b',rev);assert.equal(inbox.signals.length,1);assert.equal(inbox.signals[0].sender,'tester-a');
const signalCursor=inbox.signals[0].seq;await sync('tester-a',rev,{signals:[signal]});inbox=await sync('tester-b',rev,{signal_cursor:signalCursor});assert.equal(inbox.signals.length,0,'Retried signaling is idempotent.');
const liveStroke={...stroke('live-stroke',1400),pressure:true,brush:'highlighter'};
const live=await post(path,{op:'live',client:'tester-a',name:'A',color:'#2d50ff',preview:liveStroke});
assert.equal(live.people.find(p=>p.id==='tester-a').preview.points.length,1400);assert.equal(live.people.find(p=>p.id==='tester-a').preview.brush,'highlighter');
assert.equal((await sync('tester-b',rev)).room.revision,rev,'Live ink must not wait for a document write.');

await post(path,{op:'put',item:{id:'concurrent-note',kind:'note',x:600,y:250,w:210,h:180,text:'Совместная мысль',color:'#fff6d9',size:17}});
a=await sync('tester-a',rev);assert.equal(a.full,false);assert.ok(a.items.some(i=>i.id==='concurrent-note'));assert.equal(a.items.some(i=>i.id==='note-1'),false);
await post(path,{op:'delete',itemId:'concurrent-note'});a=await sync('tester-b',a.room.revision);assert.equal(a.items.find(i=>i.id==='concurrent-note').deleted,1);
const {id:other}=await post('/api/rooms',{});const isolated=await post('/api/board/'+other,{op:'sync',client:'isolation-test',cursor:-1});assert.equal(isolated.items.some(i=>i.id==='stroke-a'),false);assert.equal(isolated.signals.length,0);
const invalid=await fetch(origin+path,{method:'POST',body:JSON.stringify({op:'put',item:{id:'invalid',kind:'stroke',x:0,y:0,size:3,color:'#2d50ff',points:[[0,0,5]]}})});assert.equal(invalid.status,400);
const unknown=await fetch(origin+'/api/board/'+ '0'.repeat(32),{method:'POST',body:JSON.stringify({op:'sync',client:'test'})});assert.equal(unknown.status,404);
await post(path,{op:'settings',limit:40000});
const geometry=[];
for(const type of GEO_TYPES.filter(t=>!ANNOTATION_TYPES.includes(t)&&!['parallel','perpendicular'].includes(t))){const item=makeGeometry(type,[20,40],[200,180]);await post(path,{op:'put',item});geometry.push(item);}
const base=geometry.find(i=>i.geometry.type==='line'),point=geometry.find(i=>i.geometry.type==='point');
base.geometry.ends=[{itemId:point.id,vertex:0},null];await post(path,{op:'put',item:base});
const parallel=makeGeometry('parallel',[350,200],[350,200]);parallel.geometry.source={itemId:base.id,edge:0};parallel.geometry.through={itemId:point.id,vertex:0};await post(path,{op:'put',item:parallel});
const perpendicular=makeGeometry('perpendicular',[300,300],[300,300]);perpendicular.geometry.source={itemId:base.id,edge:0};await post(path,{op:'put',item:perpendicular});
const circle = geometry.find(i => i.geometry.type === 'circle');
const segment = geometry.find(i => i.geometry.type === 'segment');
for (const type of ANNOTATION_TYPES) {
  const item = makeGeometry(type, [190, 100], [270, 160]);
  if(isTriangleTool(type)){
    item.geometry.parents=[{itemId:geometry.find(i=>i.geometry.type==='triangle').id,edge:0}];
  }else if(['chord','tangent'].includes(type)){
    item.geometry.parents=[{itemId:circle.id}];
    item.geometry.handles=type==='chord'?[[1,0],[0,1]]:[[1,0]];
  }else if (['center','diameter','radius'].includes(type)) {
    item.geometry.parents = [{itemId:circle.id}];
  } else if (type === 'intersection') {
    item.geometry.parents = [{itemId:base.id,edge:0}, {itemId:perpendicular.id,edge:0}];
  } else if (['midpoint','perp-bisector','segment-mark','length'].includes(type)) {
    item.geometry.parents = [{itemId:segment.id,edge:0}];
  }
  await post(path, {op:'put',item});
}
base.geometry.handles[1]=[80,250];await post(path,{op:'put',item:base});point.x+=60;point.y+=20;await post(path,{op:'put',item:point});
const document=await sync('tester-b'),objects=new Map(document.items.filter(i=>!i.deleted).map(i=>[i.id,i]));
const storedGeometry = [...objects.values()].filter(i => i.kind === 'geometry');
assert.deepEqual(storedGeometry.map(i => i.geometry.type).sort(), [...GEO_TYPES].sort());
for (const item of storedGeometry) {
  assert.ok(resolveGeometry(item, objects), 'Unresolved construction: ' + item.geometry.type);
}
const baseGeo=resolveGeometry(objects.get(base.id),objects),pa=resolveGeometry(objects.get(parallel.id),objects),pe=resolveGeometry(objects.get(perpendicular.id),objects),direction=sub(baseGeo.vertices[1],baseGeo.vertices[0]);
assert.ok(Math.abs(cross(direction,sub(pa.vertices[1],pa.vertices[0])))<1e-6);assert.ok(Math.abs(dot(direction,sub(pe.vertices[1],pe.vertices[0])))<1e-6);assert.equal(objects.get(parallel.id).geometry.through.itemId,point.id);assert.equal(objects.get(base.id).geometry.ends[0].itemId,point.id);assert.deepEqual(baseGeo.vertices[0],[point.x,point.y]);
const malformed=await fetch(origin+path,{method:'POST',body:JSON.stringify({op:'put',item:{...makeGeometry('square',[0,0],[100,100]),geometry:{type:'square',handles:[[0,0]]}}})});assert.equal(malformed.status,400);
// New clients never receive legacy partial previews; completed binary objects are durable atomically.
const quiet=await sync('tester-c',-1,{protocol:2,heartbeat:true});assert.ok(quiet.people.every(p=>p.preview===null));
const seen=quiet.people.find(p=>p.id==='tester-c').seen;
const noHeartbeat=await sync('tester-c',quiet.room.revision,{protocol:2,heartbeat:false});assert.equal(noHeartbeat.people.find(p=>p.id==='tester-c').seen,seen);
await post(path,{op:'settings',limit:100000,fade:2});
const big={...stroke('binary-complete',16384),commit:'atomic-revision-1',pressure:true};
let response=await fetch(origin+path+'/stroke',{method:'POST',headers:{'Content-Type':STROKE_MIME},body:encodeStroke(big)});assert.equal(response.status,200,await response.text());
const stored=(await sync('tester-b',-1,{protocol:2})).items.find(i=>i.id===big.id);assert.equal(stored.points.length,16384);assert.equal(stored.commit,big.commit);assert.equal(stored.pressure,false);assert.ok(stored.points.every(p=>p[2]===.5));
response=await fetch(origin+path+'/stroke',{method:'POST',body:new Uint8Array(20)});assert.equal(response.status,400);
const oversize=encodeStroke(big).slice(0);new DataView(oversize).setUint32(8,20000,true);response=await fetch(origin+path+'/stroke',{method:'POST',body:oversize});assert.equal(response.status,400);
await post(path,{op:'title',title:'Проверенная доска'});assert.equal((await sync('tester-a')).room.title,'Проверенная доска');
await clearTestBoard(origin+path);const cleared=await sync('tester-b');assert.ok(cleared.items.every(i=>i.deleted));
await fs.writeFile('tests/qa-room.json',JSON.stringify({id:other}));
console.log('PASS: persistence, concurrent clients, delta sync, room isolation, oldest-first ink buffer, shared object reserve, deletion, validation, idempotent signaling, atomic binary persistence, fixed pressure, heartbeat suppression, preview-free protocol 2, '+storedGeometry.length+' persisted geometry tools and dynamic line dependencies.');
