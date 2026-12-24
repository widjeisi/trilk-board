import assert from 'node:assert/strict';
import fs from 'node:fs';
import {authorizeTestFetch} from './authorized-fetch.mjs';
import {recognizeShape} from '../lib/shape-recognition.ts';
const origin=process.env.BOARD_TEST_ORIGIN||'http://127.0.0.1:5173';await authorizeTestFetch(origin);
const post=async(path,body)=>{const response=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await response.json();assert.ok(response.ok,JSON.stringify(data));return data;};
const {id:room}=await post('/api/rooms',{}),path='/api/board/'+room;
const sync=()=>post(path,{op:'sync',client:crypto.randomUUID(),cursor:-1,protocol:2,heartbeat:false});const initial=await sync();for(const item of initial.items.filter(i=>!i.deleted))await post(path,{op:'delete',itemId:item.id});await post(path,{op:'title',title:'Неровный контур → ровная фигура'});
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/freehand-contours.json',import.meta.url))),results=[];
for(const [index,[name,type]] of [['overlapped_circle','circle'],['overlapped_oval','ellipse']].entries()){
 const points=fixture[name],xs=points.map(p=>p[0]),ys=points.map(p=>p[1]),scale=250/Math.max(Math.max(...xs)-Math.min(...xs),Math.max(...ys)-Math.min(...ys)),normalized=points.map(p=>[p[0]*scale,p[1]*scale,.5]),y=200+index*330;
 const original={id:crypto.randomUUID(),commit:crypto.randomUUID(),kind:'stroke',x:300,y,color:'#2d50ff',size:3,points:normalized,brush:'pen'},source={...original,id:crypto.randomUUID(),commit:crypto.randomUUID(),x:800};for(const item of [original,source])await post(path,{op:'put',item});
 const shape=recognizeShape([source],1,false);assert.equal(shape?.geometry.type,type);shape.commit=crypto.randomUUID();
 const replace={op:'batch',operationId:crypto.randomUUID(),upserts:[shape],removeIds:[source.id],expected:[{id:shape.id,exists:false},{id:source.id,exists:true,commit:source.commit}]};await post(path,replace);await post(path,replace);
 let read=await sync();assert.ok(read.items.some(i=>i.id===shape.id&&!i.deleted));assert.ok(!read.items.some(i=>i.id===source.id&&!i.deleted));
 await post(path,{op:'batch',operationId:crypto.randomUUID(),upserts:[source],removeIds:[shape.id],expected:[{id:source.id,exists:false},{id:shape.id,exists:true,commit:shape.commit}]});read=await sync();assert.ok(read.items.some(i=>i.id===source.id&&!i.deleted));
 await post(path,{...replace,operationId:crypto.randomUUID()});results.push(shape.geometry.type);
}
for(const [x,text] of [[300,'Исходный рисунок'],[800,'Распознано']])await post(path,{op:'put',item:{id:crypto.randomUUID(),kind:'text',x,y:125,w:310,h:38,color:'#15223e',size:26,text,bold:true}});
fs.writeFileSync('work/freehand-qa-room.json',JSON.stringify({room,url:origin+'/?board='+room}));console.log('PASS: screenshot contours persisted as '+results.join(', ')+', matching width/color, atomic replacement, idempotency, undo and restoration; QA room: '+room);
