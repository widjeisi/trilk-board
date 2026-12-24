import assert from 'node:assert/strict';
import {appendStrokePoint,traceStroke,drawStroke} from '../lib/board.ts';
import {completeStroke,encodeStroke,decodeStroke} from '../lib/stroke-codec.ts';
class RecordingPath{
 constructor(copy){this.commands=copy?[...copy.commands]:[];}
 moveTo(...p){this.commands.push(['move',...p]);}
 bezierCurveTo(...p){this.commands.push(['cubic',...p]);}
}
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} != ${b}`);
const cubic=(a,b,c,d,t)=>(1-t)**3*a+3*(1-t)**2*t*b+3*(1-t)*t*t*c+t**3*d;
function curvePoints(points,smoothing){const path=new RecordingPath();traceStroke(path,points,smoothing);const result=[];let a=points[0];for(const command of path.commands.slice(1)){const c=command.slice(1);for(let t=0;t<1;t+=.1)result.push([cubic(a[0],c[0],c[2],c[4],t),cubic(a[1],c[1],c[3],c[5],t)]);a=[c[4],c[5]];}return [...result,a];}
// Stronger input filtering without a time-based delay or loss of endpoints.
for(const zoom of [.15,1,3]){
 const points=[[0,0,.5]],raw=[];
 for(let i=1;i<400;i++){
  const next=[i*.8/zoom,(i%2?.6:-.6)/zoom,.9];raw.push(next);appendStrokePoint(points,next,zoom);
  assert.ok(Math.hypot(points.at(-1)[0]-next[0],points.at(-1)[1]-next[1])*zoom<2.61);
 }
 const energy=a=>a.slice(20).reduce((n,p)=>n+p[1]**2,0)/(a.length-20);
 assert.ok(energy(points)<energy(raw)*.08,'At least 92% of alternating jitter energy must be removed.');
 const end=[500/zoom,70/zoom,.1];appendStrokePoint(points,end,zoom,true);assert.deepEqual(points.at(-1),[end[0],end[1],.5]);
 const fast=[[0,0,.5]];appendStrokePoint(fast,[250/zoom,0,.5],zoom);assert.ok(Math.abs(fast.at(-1)[0]*zoom-250)<.01);
}
const points=[[0,0,.5],[7,30,.5],[20,45,.5],[45,47,.5],[45,47,.5],[80,10,.5],[12,-20,.5]];
const path=new RecordingPath();traceStroke(path,points);const end=path.commands.at(-1).slice(-2);near(end[0],12);near(end[1],-20);
let start=points[0];
for(let n=1;n<path.commands.length;n++){
 const c=path.commands[n].slice(1);assert.ok(c.every(Number.isFinite));
 for(let axis=0;axis<2;axis++)for(let t=0;t<=1;t+=.05){const value=cubic(start[axis],c[axis],c[axis+2],c[axis+4],t);assert.ok(value>=Math.min(...points.map(p=>p[axis]))-1e-6&&value<=Math.max(...points.map(p=>p[axis]))+1e-6,'Spline must stay inside the input convex hull bounds.');}
 if(n+1<path.commands.length){const next=path.commands[n+1].slice(1);for(let axis=0;axis<2;axis++){near(c[axis+4]-c[axis+2],next[axis]-c[axis+4]);near(c[axis+4]-2*c[axis+2]+c[axis],c[axis+4]-2*next[axis]+next[axis+2]);}}
 start=c.slice(-2);
}
// Dense and sparse representations of the same polyline produce the same curve.
const sparse=[[0,0,.5],[300,0,.5],[300,90,.5]],dense=[];for(let i=0;i<=300;i++)dense.push([i,0,.5]);for(let i=1;i<=90;i++)dense.push([300,i,.5]);
const sparsePath=new RecordingPath(),densePath=new RecordingPath();traceStroke(sparsePath,sparse);traceStroke(densePath,dense);assert.equal(densePath.commands.length,sparsePath.commands.length);for(let i=0;i<densePath.commands.length;i++)for(let j=1;j<densePath.commands[i].length;j++)near(densePath.commands[i][j],sparsePath.commands[i][j]);
// RDP packing must not produce a visible jump at release; receiver uses the same geometry.
const live=[];for(let i=0;i<600;i++)appendStrokePoint(live,[i*.6,Math.sin(i/28)*35+(i%2?.4:-.4),.5]);appendStrokePoint(live,[360,Math.sin(600/28)*35,.5],1,true);
const item={id:'curve',kind:'stroke',x:0,y:0,color:'#2d50ff',size:3,points:live},saved=completeStroke(item,.15),received=decodeStroke(encodeStroke(saved));
const a=curvePoints(live),b=curvePoints(saved.points).map(p=>[p[0]+saved.x,p[1]+saved.y]);
const error=(a,b)=>Math.max(...a.map(p=>Math.min(...b.map(q=>Math.hypot(p[0]-q[0],p[1]-q[1])))));
const deviation=Math.max(error(a,b),error(b,a));assert.ok(deviation<.75,'Curve deviation at release: '+deviation);
assert.deepEqual(received.points,saved.points);
// Live rendering appends cached geometry and retains identical final/exported curves.
globalThis.Path2D=RecordingPath;
const growing=[],cachedItem={...item,points:growing};let rendered;
const ctx={save(){},restore(){},translate(){},beginPath(){},arc(){},fill(){},stroke(p){rendered=p;}};
for(const p of points){growing.push(p);drawStroke(ctx,cachedItem);if(growing.length>1){const full=new RecordingPath();traceStroke(full,growing);assert.deepEqual(rendered.commands,full.commands);}}
delete globalThis.Path2D;
const huge=new RecordingPath();traceStroke(huge,[[0,0,.5],[9000000,9000000,.5],[-9000000,9000000,.5]]);assert.ok(huge.commands.length<16400,'Rendering work stays bounded for very long coordinates.');
// Splitting a physical segment into more input events must not change the filter.
function splitInput(count,zoom=1){const pts=[[0,0,.5]],vertices=[[0,0],[30,0],[30,20],[5,20]];for(let n=1;n<vertices.length;n++)for(let i=1;i<=count;i++){const t=i/count,a=vertices[n-1],b=vertices[n];appendStrokePoint(pts,[(a[0]+(b[0]-a[0])*t)/zoom,(a[1]+(b[1]-a[1])*t)/zoom,.9],zoom);}return pts;}
const sparseInput=splitInput(1).at(-1);for(const count of [4,20,80]){const last=splitInput(count).at(-1);near(last[0],sparseInput[0]);near(last[1],sparseInput[1]);}
// The same physical handwriting has the same smoothing at 15%, 100% and 300% zoom.
const reference=curvePoints(splitInput(20),5);for(const zoom of [.15,3]){const points=splitInput(20,zoom),curve=curvePoints(points,5/zoom).map(p=>[p[0]*zoom,p[1]*zoom]);assert.ok(Math.max(error(reference,curve),error(curve,reference))<.001);}
for(const zoom of [.15,1,3]){const live=splitInput(20,zoom),item={id:'zoomed',kind:'stroke',x:0,y:0,color:'#2d50ff',size:3,smoothing:5/zoom,points:live},saved=decodeStroke(encodeStroke(completeStroke(item,.15/zoom))),before=curvePoints(live,item.smoothing).map(p=>[p[0]*zoom,p[1]*zoom]),after=curvePoints(saved.points,saved.smoothing).map(p=>[(p[0]+saved.x)*zoom,(p[1]+saved.y)*zoom]);assert.ok(Math.max(error(before,after),error(after,before))<.75);}
// Consistent bends receive less filtering, keeping small handwritten loops open.
for(const radius of [10,30]){const loop=[];for(let i=0;i<700;i++){const angle=i*Math.PI*4/699;appendStrokePoint(loop,[Math.cos(angle)*radius,Math.sin(angle)*radius,.5]);}const middle=curvePoints(loop).slice(100,-100),mean=middle.reduce((n,p)=>n+Math.hypot(...p),0)/middle.length;assert.ok(mean>radius-(radius===10?1:.6),'Small loop radius changed too much: '+mean);}
// Scale travels in the binary packet; caches honor a different rendering scale.
const scaled={...saved,smoothing:5/.15};assert.equal(decodeStroke(encodeStroke(scaled)).smoothing,scaled.smoothing);assert.equal(decodeStroke(encodeStroke({...saved})).smoothing,undefined);
globalThis.Path2D=RecordingPath;for(const step of [5/3,5,5/.15,2.5]){drawStroke(ctx,{...item,points,smoothing:step});const full=new RecordingPath();traceStroke(full,points,step);assert.deepEqual(rendered.commands,full.commands);}delete globalThis.Path2D;
console.log('PASS: segment-frequency independence, physical zoom invariance, small-loop preservation, smoothing metadata and cache scale invalidation.');
console.log('PASS: >=92% input jitter reduction, <=2.6 px spatial displacement, immediate fast motion, exact endpoints, continuous tangent and curvature, convex hull bounds, density independence, '+deviation.toFixed(3)+' px release deviation, identical receiver/cache/export geometry, bounded rendering.');
