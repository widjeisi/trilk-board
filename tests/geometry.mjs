import assert from 'node:assert/strict';
import {GEO_TYPES,ANNOTATION_TYPES,makeGeometry,cleanGeometry,resolveGeometry,resolveEdge,moveGeometryHandle,validGeometry,clipLine,pickEdge,pickAnchor,dependentIds,geometryHit,sub,norm,dot,cross} from '../lib/geometry.ts';
const near=(a,b,tol=1e-6)=>assert.ok(Math.abs(a-b)<=tol*Math.max(1,Math.abs(a),Math.abs(b)),`${a} != ${b}`);
const length=(a,b)=>norm(sub(b,a));
function invariants(item,map=new Map()){
 const g=resolveGeometry(item,map);assert.ok(g);assert.ok(g.vertices.flat().every(Number.isFinite));const v=g.vertices,t=item.geometry.type;
 if(g.kind!=='polygon')return;
 const sides=v.map((p,i)=>sub(v[(i+1)%v.length],p));
 if(t==='square'||t==='rhombus')sides.forEach(s=>near(norm(s),norm(sides[0])));
 if(t==='square'||t==='rectangle')near(dot(sides[0],sides[1]),0);
 if(t==='rectangle'||t==='parallelogram'){near(cross(sides[0],sides[2]),0);near(cross(sides[1],sides[3]),0);}
 if(t==='triangle-isosceles')near(length(v[0],v[2]),length(v[1],v[2]));
 if(t==='triangle-equilateral'){near(length(v[0],v[1]),length(v[1],v[2]));near(length(v[0],v[1]),length(v[2],v[0]));}
 if(t==='triangle-right')near(dot(sub(v[1],v[0]),sub(v[2],v[0])),0);
 if(t.startsWith('trapezoid'))near(cross(sides[0],sides[2]),0);
 if(t==='trapezoid-isosceles')near(length(v[0],v[3]),length(v[1],v[2]));
 if(t==='trapezoid-right')near(dot(sub(v[1],v[0]),sub(v[3],v[0])),0);
}
for(const type of ['triangle','triangle-right','triangle-isosceles','triangle-equilateral']){
 for(const end of [[80,0],[-80,0],[0,80],[0,-80],[100,1],[-1,-100],[100,-80],[-100,80]]){
  const item=makeGeometry(type,[0,0],end);
  item.geometry=cleanGeometry(item.geometry);
  assert.ok(validGeometry(item,new Map()),type+' '+end);
  invariants(item);
 }
 assert.equal(validGeometry(makeGeometry(type,[0,0],[0,0]),new Map()),false);
}
let count=0;
for(const type of GEO_TYPES.filter(t=>t!=='parallel'&&t!=='perpendicular'&&!ANNOTATION_TYPES.includes(t))){
 let item=makeGeometry(type,[10,20],[190,140]);item.geometry=cleanGeometry(item.geometry);assert.equal(validGeometry(item,new Map()),true,type);invariants(item);
 for(let step=0;step<80;step++){
  const index=step%item.geometry.handles.length,p=[Math.sin(step*2.41)*230+80,Math.cos(step*1.79)*160+90];
  const candidate=moveGeometryHandle(item,index,p);if(validGeometry(candidate,new Map())){item=candidate;invariants(item);count++;}
 }
}
const a=makeGeometry('point',[30,80],[30,80]),b=makeGeometry('point',[230,140],[230,140]),p=makeGeometry('point',[110,250],[110,250]);
const line=makeGeometry('line',[30,80],[230,140]);line.geometry.ends=[{itemId:a.id,vertex:0},{itemId:b.id,vertex:0}];
const parallel=makeGeometry('parallel',[110,250],[110,250]);parallel.geometry.source={itemId:line.id,edge:0};parallel.geometry.through={itemId:p.id,vertex:0};
const perpendicular=makeGeometry('perpendicular',[320,200],[320,200]);perpendicular.geometry.source={itemId:line.id,edge:0};
const chained=makeGeometry('parallel',[400,300],[400,300]);chained.geometry.source={itemId:perpendicular.id,edge:0};
const map=new Map([a,b,p,line,parallel,perpendicular,chained].map(i=>[i.id,i]));
for(let step=0;step<30;step++){
 b.x=180+Math.sin(step)*120;b.y=140+Math.cos(step)*90;p.x=110+step*4;p.y=250-step;
 const base=resolveEdge({itemId:line.id,edge:0},map),pa=resolveGeometry(parallel,map),pe=resolveGeometry(perpendicular,map),ch=resolveGeometry(chained,map);
 const d=sub(base.b,base.a);near(cross(d,sub(pa.vertices[1],pa.vertices[0])),0);near(dot(d,sub(pe.vertices[1],pe.vertices[0])),0);near(dot(d,sub(ch.vertices[1],ch.vertices[0])),0);
 assert.deepEqual(pa.vertices[0],[p.x,p.y]);assert.deepEqual(base.a,[a.x,a.y]);assert.deepEqual(base.b,[b.x,b.y]);
}
assert.equal(resolveGeometry(line,map).editable[0],false);
assert.ok(dependentIds(a.id,map).includes(chained.id));assert.ok(dependentIds(p.id,map).includes(parallel.id));
const tri=makeGeometry('triangle-isosceles',[20,20],[180,160]);map.set(tri.id,tri);const anchored=makeGeometry('perpendicular',[0,0],[0,0]);anchored.geometry.source={itemId:tri.id,edge:0};anchored.geometry.through={itemId:tri.id,vertex:2};map.set(anchored.id,anchored);
map.set(tri.id,moveGeometryHandle(tri,2,[130,-80]));assert.deepEqual(resolveGeometry(anchored,map).vertices[0],resolveGeometry(map.get(tri.id),map).vertices[2]);
assert.deepEqual(clipLine([2,0],[2,1],{x:0,y:0,w:10,h:20}),[[2,0],[2,20]]);assert.deepEqual(clipLine([0,3],[1,3],{x:0,y:0,w:10,h:20}),[[0,3],[10,3]]);assert.equal(clipLine([-2,0],[-2,1],{x:0,y:0,w:10,h:20}),null);
const square=makeGeometry('square',[10,10],[110,110]);map.set(square.id,square);assert.equal(geometryHit(square,[60,60],map,1),true);assert.ok(pickEdge([60,10],new Map([[square.id,square]]),3));assert.ok(pickAnchor([10.5,10.5],new Map([[square.id,square]]),3));
assert.throws(()=>cleanGeometry({type:'square',handles:[[0,0]]}));assert.throws(()=>cleanGeometry({type:'circle',handles:[[0,0],[Infinity,0]]}));assert.equal(validGeometry({...makeGeometry('triangle',[0,0],[100,100]),geometry:{type:'triangle',handles:[[0,0],[50,50],[100,100]]}},new Map()),false);
const cycleA=makeGeometry('parallel',[0,0],[0,0]),cycleB=makeGeometry('perpendicular',[0,0],[0,0]);cycleA.geometry.source={itemId:cycleB.id,edge:0};cycleB.geometry.source={itemId:cycleA.id,edge:0};assert.equal(resolveGeometry(cycleA,new Map([[cycleA.id,cycleA],[cycleB.id,cycleB]])),null);
console.log(`PASS: basic geometry tools, ${count} constrained handle edits, dynamic point/vertex dependencies, parallel/perpendicular chains, line clipping, selection/snapping, deletion dependencies, degenerate geometry and cycle protection.`);
