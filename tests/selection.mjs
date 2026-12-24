import {authorizeTestFetch,clearTestBoard} from './authorized-fetch.mjs';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {bounds,selectionRect,enclosedIds,selectionBounds,contains,canMoveSelection,translateSelection} from '../lib/selection.ts';
import {makeGeometry,resolveGeometry} from '../lib/geometry.ts';
const color='#2d50ff',base={color,size:3};
const items=[
 {...base,id:'ink',kind:'stroke',x:10,y:20,points:[[0,0,.5],[20,12,.5],[30,0,.5]]},
 {...base,id:'text',kind:'text',x:50,y:20,text:'Текст',size:10},
 {...base,id:'note',kind:'note',x:10,y:60,w:40,h:30,text:'Мысль'},
 {...base,id:'image',kind:'image',x:60,y:60,w:30,h:30,assetId:'a'.repeat(32)},
 {...base,id:'fill',kind:'fill',x:100,y:20,w:30,h:30,paths:[[[0,0],[30,0],[0,30]]]},
 {...base,id:'reverse',kind:'rect',x:130,y:90,w:-20,h:-30},
 {...makeGeometry('circle',[160,40],[175,40]),id:'circle'},
 {...makeGeometry('line',[20,30],[30,40]),id:'infinite'},
 {...base,id:'fading',kind:'stroke',x:10,y:10,points:[[0,0,.5]],fading:1},
 {...base,id:'outside',kind:'note',x:190,y:10,w:50,h:50},
];
const all=new Map(items.map(i=>[i.id,i]));
assert.deepEqual(enclosedIds(all,{x:0,y:0,w:180,h:100}),['ink','text','note','image','fill','reverse','circle']);
for(const a of [[0,0],[180,0],[0,100],[180,100]]){const b=[180-a[0],100-a[1]];assert.deepEqual(selectionRect(a,b),{x:0,y:0,w:180,h:100});}
assert.ok(!enclosedIds(all,{x:10,y:20,w:30,h:12}).includes('ink'),'The entire stroke width must fit, not just its centerline.');
assert.ok(!enclosedIds(all,{x:0,y:0,w:200,h:50}).includes('outside'),'Touching the frame does not select a partly enclosed object.');
assert.deepEqual(bounds(items[5]),{x:110,y:60,w:20,h:30});
const before=structuredClone(items.slice(0,7)),moved=translateSelection(before,35,-70),movedMap=new Map(moved.map(i=>[i.id,i]));
assert.ok(canMoveSelection(before));assert.deepEqual(before,items.slice(0,7),'Moving must not mutate undo snapshots.');
for(let i=0;i<before.length;i++){assert.equal(moved[i].x,before[i].x+35);assert.equal(moved[i].y,before[i].y-70);}
const box=selectionBounds(before,all),next=selectionBounds(moved,movedMap);assert.equal(next.x,box.x+35);assert.equal(next.y,box.y-70);assert.equal(next.w,box.w);assert.equal(next.h,box.h);assert.ok(contains(box,[box.x,box.y]));
const anchor={...makeGeometry('point',[20,20],[20,20]),id:'anchor'},segment={...makeGeometry('segment',[20,20],[80,50]),id:'segment'};segment.geometry.ends=[{itemId:'anchor',vertex:0},null];
assert.equal(canMoveSelection([segment]),false);assert.equal(canMoveSelection([anchor,segment]),true);
const connected=new Map([[anchor.id,anchor],[segment.id,segment]]),geometryBefore=resolveGeometry(segment,connected),shifted=translateSelection([anchor,segment],50,25),connectedMoved=new Map(shifted.map(i=>[i.id,i])),geometryAfter=resolveGeometry(connectedMoved.get('segment'),connectedMoved);
assert.deepEqual(geometryAfter.vertices,geometryBefore.vertices.map(p=>[p[0]+50,p[1]+25]),'Attached and unattached endpoints move exactly once.');
assert.equal(selectionBounds([],all),null);
console.log('PASS: containment for ink/text/note/image/fill/geometry, reverse frames and dimensions, stroke width, fading/infinite exclusions, immutable group translation, connected anchors move once.');
if(process.env.TEST_ORIGIN){
 const origin=process.env.TEST_ORIGIN;await authorizeTestFetch(origin);const r=await fetch(origin+'/api/rooms',{method:'POST'});assert.equal(r.status,201);const {id}=await r.json();
 const api=async(body)=>{const r=await fetch(origin+'/api/board/'+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});assert.equal(r.status,200,await r.text());};
 await clearTestBoard(origin+'/api/board/'+id);await api({op:'title',title:'Выделение объектов рамкой'});
 const png=readFileSync(new URL('../../image-fixture.png',import.meta.url));const upload=await fetch(origin+'/api/board/'+id+'/assets',{method:'POST',headers:{'Content-Type':'image/png'},body:png});assert.equal(upload.status,201);const asset=await upload.json();
 const fixtures=[
  {...base,id:'qa-heading',kind:'text',x:370,y:150,text:'Выделяйте и двигайте вместе',size:28,bold:true,color:'#15223e'},
  {...base,id:'qa-text',kind:'text',x:400,y:250,text:'Одна рамка — несколько объектов',size:19,color:'#15223e'},
  {...base,id:'qa-note',kind:'note',x:410,y:320,w:180,h:120,text:'01\nОбщая идея',color:'#fff6d9',size:17},
  {...base,id:'qa-ink',kind:'stroke',x:410,y:510,points:Array.from({length:90},(_,i)=>[i*2,Math.sin(i/12)*20,.5])},
  {...makeGeometry('circle',[760,360],[830,360]),id:'qa-circle',fill:'#50a68d',fillOpacity:.25},
  {...base,id:'qa-image',kind:'image',x:630,y:465,w:170,h:99,assetId:asset.id,text:'Скриншот'},
  {...base,id:'qa-fill',kind:'fill',x:850,y:480,w:100,h:75,paths:[[[0,75],[50,0],[100,75]]],color:'#ef7d64',fillOpacity:.5},
  {...base,id:'qa-outside',kind:'text',x:1080,y:390,text:'За рамкой',size:17,color:'#76839b'},
 ];
 for(const item of fixtures)await api({op:'put',item});
 const expected=fixtures.slice(1,-1).map(i=>i.id);assert.equal(expected.length,6);writeFileSync(new URL('./qa-room.json',import.meta.url),JSON.stringify({id,expected,fixtures}));console.log('Prepared isolated selection QA room '+id+' with 6 objects and 2 exclusions.');
}
