import assert from 'node:assert/strict';
import {makeGeometry,cleanGeometry,resolveGeometry,curveIntersections,dependentIds,geometryDependencies,dot,sub} from '../lib/geometry.ts';
import {recognizeShape,joinedShapePath,ShapeRecognitionQueue} from '../lib/shape-recognition.ts';
const near=(a,b,t=.001)=>assert.ok(Math.abs(a-b)<t,`${a} != ${b}`);
const circle=makeGeometry('circle',[100,100],[200,100]),line=makeGeometry('line',[-100,100],[300,100]),segment=makeGeometry('segment',[20,30],[220,30]);
const map=new Map([circle,line,segment].map(i=>[i.id,i]));
function construction(type,handles,parents,refs){const i={...makeGeometry(type,[0,0],[10,10]),geometry:cleanGeometry({type,handles,parents,refs})};map.set(i.id,i);return i;}
const center=construction('center',[[0,0]],[{itemId:circle.id}]);const midpoint=construction('midpoint',[[0,0],[0,0]],[{itemId:segment.id,edge:0}]);
assert.deepEqual(resolveGeometry(center,map).vertices,[[100,100]]);assert.deepEqual(resolveGeometry(midpoint,map).vertices,[[120,30]]);
circle.x=150;segment.x=60;assert.deepEqual(resolveGeometry(center,map).vertices,[[150,100]]);assert.deepEqual(resolveGeometry(midpoint,map).vertices,[[160,30]]);
assert.ok(dependentIds(circle.id,map).includes(center.id));assert.deepEqual(geometryDependencies(midpoint.geometry),[segment.id]);
const angle=construction('angle',[[60,30],[60,90],[120,90]]);assert.equal(resolveGeometry(angle,map).label.text,'90°');assert.equal(resolveGeometry(angle,map).paths[0].length,3);
const angleBis=construction('angle-bisector',[[60,30],[60,90],[120,90]]);const bis=resolveGeometry(angleBis,map).vertices;near(Math.abs(bis[1][0]-bis[0][0]),Math.abs(bis[1][1]-bis[0][1]));
const per=construction('perp-bisector',[[0,0],[0,0]],[{itemId:segment.id,edge:0}]);let p=resolveGeometry(per,map);near(dot(sub(p.vertices[1],p.vertices[0]),[200,0]),0);
const radius=construction('radius',[[250,100]],[{itemId:circle.id}]);assert.equal(resolveGeometry(radius,map).label.text,'r = 4,2 ед.');
let intersections=curveIntersections([{itemId:circle.id},{itemId:line.id,edge:0}],map);assert.equal(intersections.length,2);near(intersections[0][0],50);near(intersections[1][0],250);
const tangent=makeGeometry('line',[0,200],[300,200]);map.set(tangent.id,tangent);assert.equal(curveIntersections([{itemId:circle.id},{itemId:tangent.id,edge:0}],map).length,1);
const finite=makeGeometry('segment',[500,100],[600,100]);map.set(finite.id,finite);assert.equal(curveIntersections([{itemId:circle.id},{itemId:finite.id,edge:0}],map).length,0);
const c2=makeGeometry('circle',[250,100],[350,100]);map.set(c2.id,c2);assert.equal(curveIntersections([{itemId:circle.id},{itemId:c2.id}],map).length,2);
const intersect=construction('intersection',[[0,0]],[{itemId:circle.id},{itemId:line.id,edge:0}]);assert.deepEqual(resolveGeometry(intersect,map).vertices,[intersections[0]]);
line.y=1000;assert.equal(resolveGeometry(intersect,map),null);line.y=100;
const anchored=construction('angle',[[0,0],[0,0],[220,90]],undefined,[{itemId:segment.id,vertex:0},{itemId:segment.id,vertex:1},null]);assert.ok(resolveGeometry(anchored,map));segment.y=50;assert.equal(resolveGeometry(anchored,map).handles[0][1],50);assert.equal(resolveGeometry(anchored,map).editable.some(Boolean),false);
assert.throws(()=>cleanGeometry({type:'intersection',handles:[[0,0]],parents:[{itemId:circle.id}]}));assert.throws(()=>cleanGeometry({type:'angle',handles:[[0,0],[0,1],[1,1]],refs:[{itemId:'bad/../id',vertex:0},null,null]}));
const cycle=construction('center',[[0,0]],[{itemId:center.id}]);center.geometry.parents=[{itemId:cycle.id}];assert.equal(resolveGeometry(center,map),null);
const stroke=points=>({id:crypto.randomUUID(),kind:'stroke',x:0,y:0,color:'#2d50ff',size:3,brush:'pen',points:points.map((p,i)=>[...p,i])});
const trace=(v,noise=.7)=>{const points=[];for(let i=0;i<v.length;i++){const a=v[i],b=v[(i+1)%v.length];for(let t=0;t<1;t+=.025)points.push([a[0]+(b[0]-a[0])*t+Math.sin(t*85+i)*noise,a[1]+(b[1]-a[1])*t+Math.cos(t*79+i)*noise]);}points.push(v[0]);return points;};
let cases=0;
for(const type of ['circle','ellipse','square','rectangle','rhombus','triangle','triangle-isosceles','triangle-equilateral','triangle-right','parallelogram','trapezoid','trapezoid-isosceles','trapezoid-right']){
 const item=makeGeometry(type,[200,150],[400,310]);if(type==='trapezoid')item.geometry.handles=[[0,160],[200,160],[160,0],[100,0]];const g=resolveGeometry(item,new Map());let path;if(g.kind==='circle'||g.kind==='ellipse'){const c=g.vertices[0],rx=g.radius||g.radii[0],ry=g.radius||g.radii[1];path=Array.from({length:200},(_,i)=>{const t=i/199*Math.PI*2;return[c[0]+Math.cos(t)*rx+Math.sin(i*1.7)*.8,c[1]+Math.sin(t)*ry+Math.cos(i*1.3)*.8];});}else path=trace(g.vertices);
 for(const angle of [0,.47,1.43]){const rotated=path.map(p=>[p[0]*Math.cos(angle)-p[1]*Math.sin(angle),p[0]*Math.sin(angle)+p[1]*Math.cos(angle)]);const shape=recognizeShape([stroke(rotated)]);assert.ok(shape,`missed ${type} rotation ${angle}`);assert.equal(shape.geometry.type,type,`classified ${type} as ${shape?.geometry.type}`);assert.equal(shape.color,'#2d50ff');assert.equal(shape.size,3);cases++;}
}
assert.equal(recognizeShape([stroke([[0,0],[50,80],[0,80],[50,0],[0,0]])]),null,'self crossing stays ink');
assert.equal(recognizeShape([stroke([[0,0],[4,1],[8,0]])]),null,'small handwriting stays ink');
assert.equal(recognizeShape([stroke([[0,0],[100,1],[200,0]])],1,false),null,'open strokes stay ink before the pause');
assert.equal(recognizeShape([stroke([[0,0],[100,1],[200,0]])]).geometry.type,'segment');
const pieces=[stroke([[0,0],[100,0]]),stroke([[100,0],[100,100]]),stroke([[100,100],[0,100]]),stroke([[0,100],[0,0]])];assert.ok(joinedShapePath(pieces,18));assert.equal(recognizeShape(pieces).geometry.type,'square');
assert.equal(joinedShapePath([pieces[0],stroke([[1000,1000],[1100,1100]])],18),null);assert.equal(recognizeShape([pieces[0],{...pieces[1],color:'#ff0000'}]),null);
const conversions=[];const queue=new ShapeRecognitionQueue((source,shape)=>conversions.push({source,shape}));queue.configure(false);queue.add(stroke(trace([[0,0],[100,0],[100,100],[0,100]])));assert.equal(conversions.length,0);queue.configure(true);pieces.forEach(p=>queue.add(p));assert.equal(conversions.length,1);assert.equal(conversions[0].source.length,4);queue.cancel();
const start=performance.now();for(let i=0;i<200;i++)recognizeShape([stroke(trace([[0,0],[100,0],[100,100],[0,100]]))]);console.log(`PASS: linked geometry, angle/bisectors/intersections, ${cases} rotated noisy shapes, multi-stroke queue; ${((performance.now()-start)/200).toFixed(2)} ms/shape`);
for(const calligraphy of [false,true])for(const enabled of [false,true]){const results=[],q=new ShapeRecognitionQueue((source,shape)=>results.push(shape));q.configure(enabled);q.add({...stroke(trace([[0,0],[100,0],[100,100],[0,100]])),calligraphy});assert.equal(results.length,enabled?1:0);if(enabled){assert.equal(results[0].geometry.type,'square');assert.equal(results[0].size,3);}q.cancel();q.add(stroke([[0,0],[100,1],[200,0]]));q.flush();assert.equal(results.length,enabled?2:0);q.cancel();}
console.log('PASS: shape correction and calligraphy can be toggled independently.');
