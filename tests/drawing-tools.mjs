import {authorizeTestFetch,clearTestBoard} from './authorized-fetch.mjs';
import assert from 'node:assert/strict';
import {writeFileSync} from 'node:fs';
import {floodRegion,insidePaths,cleanFillPaths,MAX_FILL_PIXELS,MAX_FILL_POINTS,drawFill} from '../lib/fill.ts';
import {drawStroke} from '../lib/board.ts';
import {encodeStroke,decodeStroke} from '../lib/stroke-codec.ts';
import {makeGeometry,moveGeometryHandle,drawGeometry} from '../lib/geometry.ts';
const width=100,height=90,mask=new Uint8Array(width*height);
for(let x=8;x<=90;x++){mask[8*width+x]=1;mask[80*width+x]=1;}
for(let y=8;y<=80;y++){mask[y*width+8]=1;mask[y*width+90]=1;}
for(let y=30;y<50;y++)for(let x=30;x<55;x++)mask[y*width+x]=1;
const paths=floodRegion(mask,width,height,20,20);assert.equal(paths.length,2,'The inner island must remain a hole.');
for(let y=10;y<78;y++)for(let x=10;x<88;x++)assert.equal(insidePaths(paths,x+.5,y+.5),!mask[y*width+x]);
const bleeding=floodRegion(mask,width,height,20,20,true);assert.equal(insidePaths(bleeding,30.5,40.5),true,'One pixel of overlap hides seams below ink.');assert.equal(insidePaths(bleeding,40.5,40.5),false,'The hole is still open.');
assert.equal(floodRegion(mask,width,height,0,0),null,'Outside region must not fill the infinite board.');
assert.equal(floodRegion(mask,width,height,30,30),null,'Clicking a boundary is rejected.');
mask[8*width+20]=0;assert.equal(floodRegion(mask,width,height,20,20),null,'A one-pixel opening must not fill the outside.');
assert.equal(floodRegion(new Uint8Array(1),MAX_FILL_PIXELS+1,1,0,0),null);
assert.throws(()=>cleanFillPaths([[[0,0],[1,1],[Infinity,2]]]));
assert.throws(()=>cleanFillPaths([Array.from({length:MAX_FILL_POINTS+1},()=>[0,0])]));
assert.deepEqual(cleanFillPaths(paths),paths);
// Diagonal touching holes still form valid rings with even-odd winding.
const diagonal=new Uint8Array(40*40);for(let y=0;y<40;y++)for(let x=0;x<40;x++)if(x===0||y===0||x===39||y===39||(x===12&&y===12)||(x===13&&y===13))diagonal[y*40+x]=1;
const rings=floodRegion(diagonal,40,40,5,5);assert.ok(rings);assert.equal(insidePaths(rings,12.5,12.5),false);assert.equal(insidePaths(rings,13.5,13.5),false);assert.equal(insidePaths(rings,14.5,13.5),true);
const calls=[],ctx={save(){},restore(){},translate(){},beginPath(){},moveTo(){},lineTo(){},bezierCurveTo(){},closePath(){},arc(){},stroke(){calls.push(['stroke',this.lineWidth]);},fill(rule){calls.push(['fill',rule,this.globalAlpha]);},setLineDash(d){calls.push(['dash',...d]);}};
const stroke={id:'dashed-test',kind:'stroke',x:0,y:0,color:'#2d50ff',size:3,brush:'dashed',points:[[0,0,.1],[20,20,.9],[40,10,.2]]};
assert.equal(decodeStroke(encodeStroke(stroke)).brush,'dashed');drawStroke(ctx,stroke);assert.ok(calls.some(c=>c[0]==='dash'&&c[1]===9&&c[2]===6));assert.ok(calls.some(c=>c[0]==='stroke'&&c[1]===3));
drawFill(ctx,{kind:'fill',x:0,y:0,paths,color:'#2d50ff',fillOpacity:.5});assert.ok(calls.some(c=>c[0]==='fill'&&c[1]==='evenodd'&&c[2]===.5));
const shape={...makeGeometry('circle',[100,100],[160,100]),fill:'#ef7d64',fillOpacity:.5};const changed=moveGeometryHandle(shape,1,[180,100]);assert.equal(changed.fill,shape.fill);drawGeometry(ctx,changed,new Map([[changed.id,changed]]),{x:0,y:0,w:500,h:500});
console.log('PASS: bounded flood, exact holes, diagonal islands, no outside leakage, fill validation, fixed-width dashed binary/rendering, even-odd export, constrained shape fill.');
if(process.env.TEST_ORIGIN){
 const origin=process.env.TEST_ORIGIN;await authorizeTestFetch(origin);let r=await fetch(origin+'/api/rooms',{method:'POST'});assert.equal(r.status,201);const {id}=await r.json();
 const api=async(body)=>{const r=await fetch(origin+'/api/board/'+id,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json();return {status:r.status,data};};
 await clearTestBoard(origin+'/api/board/'+id);await api({op:'title',title:'Плавные линии и новые инструменты'});
 const fill={id:'fill-test',kind:'fill',x:620,y:310,w:100,h:90,size:1,color:'#8a72d9',fillOpacity:.5,paths};
 assert.equal((await api({op:'put',item:fill})).status,200);assert.equal((await api({op:'put',item:shape})).status,200);
 assert.equal((await api({op:'put',item:stroke})).status,200);
 const sync=(await api({op:'sync',client:'drawing-qa',cursor:-1,protocol:2})).data;
 assert.deepEqual(sync.items.find(i=>i.id===fill.id).paths,paths);assert.equal(sync.items.find(i=>i.id===stroke.id).brush,'dashed');assert.equal(sync.items.find(i=>i.id===shape.id).fill,shape.fill);
 assert.equal((await api({op:'put',item:{...fill,paths:[[[0,0],[1,1],[null,2]]]}})).status,400);
 assert.equal((await api({op:'delete',itemId:fill.id})).status,200);assert.equal((await api({op:'put',item:fill})).status,200);
 writeFileSync(new URL('./qa-room.json',import.meta.url),JSON.stringify({id}));
 console.log('PASS: room '+id+'; shared fill/shape/dashed persistence, invalid contours rejected, delete/undo.');
}
