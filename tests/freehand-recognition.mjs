import assert from 'node:assert/strict';
import fs from 'node:fs';
import {recognizeShape,joinedShapePath,ShapeRecognitionQueue} from '../lib/shape-recognition.ts';
import {resolveGeometry} from '../lib/geometry.ts';
const fixture=JSON.parse(fs.readFileSync(new URL('./fixtures/freehand-contours.json',import.meta.url)));
const ink=points=>({id:crypto.randomUUID(),kind:'stroke',x:0,y:0,color:'#8a72d9',size:4,brush:'pen',points:points.map(p=>[...p,.5])});
const transform=(p,angle,scale=1)=>p.map(([x,y])=>[(x*Math.cos(angle)-y*Math.sin(angle))*scale+71,(x*Math.sin(angle)+y*Math.cos(angle))*scale-143]);
let cases=0;
for(const [name,type] of [['overlapped_circle','circle'],['overlapped_oval','ellipse'],['clean_circle','circle'],['angular_polygon','polygon']]){
 for(const angle of [0,.63,1.8])for(const zoom of [.3,1,2.5]){const source=ink(transform(fixture[name],angle,1/zoom)),result=recognizeShape([source],zoom,false);assert.equal(result?.geometry.type,type,`${name}, rotation ${angle}, zoom ${zoom}`);assert.equal(result.color,source.color);assert.equal(result.size,source.size);assert.ok(resolveGeometry(result,new Map()));cases++;}
}
const loop=({rx=120,ry=rx,noise=0,turns=1,count=180,start=.3}={})=>Array.from({length:count},(_,i)=>{const t=start+i/(count-1)*Math.PI*2*turns,r=1+noise*Math.sin(t*3)+noise*.4*Math.cos(t*5);return[Math.cos(t)*rx*r,Math.sin(t)*ry*r];});
for(const count of [32,90,500])for(const turns of [.96,1,1.07,1.13])for(const noise of [.015,.08]){const source=ink(loop({count,turns,noise})),result=recognizeShape([source],1,false);assert.ok(result&&['circle','ellipse'].includes(result.geometry.type),`wobbly round loop: ${JSON.stringify({count,turns,noise})}`);cases++;}
for(const type of ['C','spiral','eight','star','tail','tiny','backtrack','open rectangle']){
 let points;if(type==='C')points=loop({turns:.7});if(type==='spiral')points=loop({turns:1.8}).map((p,i)=>p.map(v=>v*(.3+i/180*.9)));if(type==='eight')points=Array.from({length:180},(_,i)=>{const t=i/179*Math.PI*2;return[120*Math.sin(t),80*Math.sin(2*t)];});if(type==='star')points=loop({noise:.4});if(type==='tail')points=[[-350,0],[-240,0],...loop({start:Math.PI})];if(type==='tiny')points=loop({rx:10});if(type==='backtrack')points=[[0,0],[100,100],[200,50],[100,100],[0,0]];if(type==='open rectangle')points=[[0,0],[150,0],[150,100],[50,100]];
 assert.equal(recognizeShape([ink(points)],1,false),null,`${type} must remain ink`);cases++;
}
assert.ok(!recognizeShape([ink(fixture.concave_polygon)])||recognizeShape([ink(fixture.concave_polygon)]).geometry.type==='polygon','A concave polygon must never become a circle/ellipse');
// Preserve actual contact endpoints during bounded resampling (including sparse input).
const source=ink([[0,0],[30,18],[80,45],[120,70]]),joined=joinedShapePath([source],18);assert.deepEqual(joined[0],[0,0]);assert.deepEqual(joined.at(-1),[120,70]);
const conversions=[],queue=new ShapeRecognitionQueue((source,shape)=>conversions.push({source,shape}));queue.configure(true,false);const closed=ink(fixture.overlapped_oval);assert.equal(queue.add(closed),true);assert.equal(conversions.length,1);assert.deepEqual(conversions[0].source,[closed]);queue.cancel();
const timing=performance.now();for(let i=0;i<100;i++)recognizeShape([ink(fixture.overlapped_circle)]);const elapsed=(performance.now()-timing)/100;assert.ok(elapsed<20,`Bounded recognition work: ${elapsed} ms`);
console.log(`PASS: ${cases} screenshot/rough-loop cases, rotation/zoom invariance, crossings and gaps, open/scribble rejection, exact endpoints, atomic queue source; ${elapsed.toFixed(2)} ms/shape.`);
