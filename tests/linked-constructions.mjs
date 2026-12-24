import assert from 'node:assert/strict';
import {
  TRIANGLE_TOOLS,REGULAR_POLYGONS,makeGeometry,resolveGeometry,pickTriangle,
  moveGeometryHandle,cleanGeometry,geometryHit,dependentIds,drawGeometry,
  add,sub,dot,cross,mul,norm,lineDistance,validGeometry,
} from '../lib/geometry.ts';
import {eraserHits} from '../lib/eraser.ts';

const near=(actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-6,actual+' != '+expected);
const point=(a,b)=>near(norm(sub(a,b)),0);
const mid=(a,b)=>mul(add(a,b),.5);
const map=new Map();
function link(type,parent,handles){
  const item={...makeGeometry(type,[0,0],[0,0]),geometry:cleanGeometry({type,parents:[parent],handles})};
  map.set(item.id,item);
  return item;
}

const triangle=makeGeometry('triangle',[10,10],[110,130]);
map.set(triangle.id,triangle);
const groups=[0,1,2].map(edge=>Object.fromEntries(TRIANGLE_TOOLS.map(type=>[type,link(type,{itemId:triangle.id,edge},[[0,0]])])));
for(const points of [
  [[0,0],[200,0],[42,180]], [[40,55],[240,55],[40,185]],
  [[300,100],[110,90],[20,210]], [[-54,-72],[27,146],[109,-13]],
]){
  triangle.geometry.handles=points;
  const vertices=resolveGeometry(triangle,map).vertices;
  for(let i=0;i<3;i++){
    const a=vertices[i],b=vertices[(i+1)%3],c=vertices[(i+2)%3];
    const get=type=>resolveGeometry(groups[i][type],map);
    assert.deepEqual(pickTriangle(a,map,4),{itemId:triangle.id,edge:i});
    point(get('median').vertices[1],mid(b,c));
    point(get('midline').vertices[0],mid(a,b));
    point(get('midline').vertices[1],mid(a,c));
    const foot=get('altitude').vertices[1];
    near(dot(sub(a,foot),sub(c,b)),0);
    near(cross(sub(foot,b),sub(c,b)),0);
    const d=get('triangle-bisector').vertices[1];
    near(norm(sub(b,d))/norm(sub(c,d)),norm(sub(a,b))/norm(sub(c,a)));
    point(get('centroid').vertices[0],mul(add(add(a,b),c),1/3));
    near(dot(sub(get('orthocenter').vertices[0],a),sub(c,b)),0);
    const circ=get('circumcircle'),ins=get('incircle');
    for(const v of vertices)near(norm(sub(v,circ.vertices[0])),circ.radius);
    near(lineDistance(ins.vertices[0],b,c),ins.radius);
    for(const item of Object.values(groups[i]))assert.ok(validGeometry(item,map));
  }
}
triangle.geometry.handles=[[0,0],[100,0],[200,0]];
for(const item of Object.values(groups[0]))assert.equal(resolveGeometry(item,map),null);
assert.equal(dependentIds(triangle.id,map).length,25);
assert.throws(()=>cleanGeometry({type:'median',handles:[[0,0]],parents:[{itemId:triangle.id,edge:3}]}));
assert.throws(()=>cleanGeometry({type:'incircle',handles:[[0,0]]}));

const circle=makeGeometry('circle',[50,50],[150,50]);
map.set(circle.id,circle);
const parent={itemId:circle.id};
const chord=link('chord',parent,[[1,0],[0,1]]);
const tangent=link('tangent',parent,[[1,1]]);
for(const r of [100,58,276]){
  circle.x+=67;circle.y-=21;circle.geometry.handles[1]=[r,0];
  const center=[circle.x,circle.y];
  const [p,q]=resolveGeometry(tangent,map).vertices;
  near(norm(sub(p,center)),r);near(dot(sub(q,p),sub(p,center)),0);
  const [u,v]=resolveGeometry(chord,map).vertices;
  point(u,add(center,[r,0]));point(v,add(center,[0,r]));
  assert.ok(geometryHit(chord,mid(u,v),map,.1));
}
assert.equal(resolveGeometry(link('chord',parent,[[1,0],[2,0]]),map),null);
assert.equal(resolveGeometry(link('tangent',parent,[[0,0]]),map),null);
assert.throws(()=>cleanGeometry({type:'chord',handles:[[1,0],[0,1]]}));
for(const type of [...REGULAR_POLYGONS,'star']){
  const item=makeGeometry(type,[15,18],[65,133]);
  const moved=moveGeometryHandle(item,0,[-21,47]);
  const resized=moveGeometryHandle(moved,1,[134,77]);
  const g=resolveGeometry(resized,map),vertices=g.vertices;
  assert.equal(vertices.length,type==='star'?10:REGULAR_POLYGONS.indexOf(type)+5);
  point(g.handles[0],[-21,47]);point(vertices[0],[134,77]);
  const side=norm(sub(vertices[0],vertices[1]));
  vertices.forEach((a,n)=>near(norm(sub(a,vertices[(n+1)%vertices.length])),side));
  const one=new Map([[resized.id,resized]]);
  const p=vertices[0];
  assert.ok(geometryHit(resized,p,one,1));
  assert.deepEqual(eraserHits(one,p,p,1),[resized.id]);
  const path=[];
  const context={save(){},restore(){},beginPath(){},closePath(){},moveTo(...p){path.push(p)},lineTo(...p){path.push(p)},stroke(){}};
  drawGeometry(context,resized,one,{x:0,y:0,w:200,h:200});
  assert.deepEqual(path,vertices);
}
console.log('PASS · Triangle centers, circles, segments and perpendiculars for acute, right and obtuse triangles, dependent chord and tangent, handles, hit testing, erasing and export');
