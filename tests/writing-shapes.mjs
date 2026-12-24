import assert from 'node:assert/strict';
import {recognizeShape,ShapeRecognitionQueue} from '../lib/shape-recognition.ts';
import {resolveGeometry,cleanGeometry,validGeometry} from '../lib/geometry.ts';
import {completeStroke,encodeStroke,decodeStroke} from '../lib/stroke-codec.ts';

const tau=2*Math.PI;
const radialPoints=(n,rx,ry=rx,inner=1)=>Array.from({length:n},(_,i)=>{
  const a=tau*i/n-.5*Math.PI, k=i%2?inner:1;
  return [rx*k*Math.cos(a),ry*k*Math.sin(a)];
});
const contours={
  circle:radialPoints(120,96), ellipse:radialPoints(120,138,62),
  square:[[0,0],[168,0],[168,168],[0,168]],
  rectangle:[[0,0],[210,0],[210,130],[0,130]],
  rhombus:[[0,80],[122,0],[244,80],[122,160]],
  parallelogram:[[0,125],[66,0],[266,0],[200,125]],
  triangle:[[0,164],[204,164],[55,0]],
  'triangle-isosceles':[[0,134],[200,134],[100,0]],
  'triangle-right':[[0,162],[195,162],[0,0]],
  'triangle-equilateral':radialPoints(3,107),
  trapezoid:[[0,145],[225,145],[186,0],[90,0]],
  'trapezoid-isosceles':[[0,140],[230,140],[172,0],[58,0]],
  'trapezoid-right':[[0,140],[226,140],[145,0],[0,0]],
  polygon:[[0,0],[190,0],[120,80],[204,155],[0,126]],
  star:radialPoints(10,123,123,.45),
};
const regular=['pentagon','hexagon','heptagon','octagon','nonagon','decagon','hendecagon','dodecagon'];
regular.forEach((name,n)=>{contours[name]=radialPoints(n+5,118)});
const profiles=[
  {angle:0,zoom:1},
  {angle:.46,zoom:.4,reverse:true,jitter:1.2},
  {angle:1.26,zoom:2.4,jitter:.85,split:true},
  {angle:2.71,zoom:.8,reverse:true,jitter:1.1,split:true},
];
function write(vertices,{angle,zoom,reverse,jitter=0,split},calligraphy=false){
  const v=reverse?[...vertices].reverse():vertices;
  const sides=v.map(([x,y],i)=>{
    const [u,w]=v[(i+1)%v.length];
    const steps=vertices.length>20?1:22;
    return Array.from({length:steps+1},(_,k)=>{
      const t=k/steps,phase=(i+t)*steps;
      const a=x+t*(u-x)+jitter*Math.sin(phase*.54);
      const b=y+t*(w-y)+jitter*Math.cos(phase*.73);
      return [(a*Math.cos(angle)-b*Math.sin(angle))/zoom+211,(a*Math.sin(angle)+b*Math.cos(angle))/zoom-141,.5];
    });
  });
  const parts=!split?[sides.flat()]:sides.length>20?[sides.slice(0,60).flat(),sides.slice(60).flat()]:sides;
  return parts.map((points,i)=>{
    if(split&&i%2)points.reverse();
    const ink={id:'sample-'+i,kind:'stroke',x:0,y:0,color:'#8a72d9',size:4,brush:'pen',calligraphy,points};
    return decodeStroke(encodeStroke(completeStroke(ink,.15/zoom)));
  });
}
const failures=[];
for(const [type,v] of Object.entries(contours)){
  for(const profile of profiles){
    const ink=write(v,profile);
    const shape=recognizeShape(ink,profile.zoom,false);
    const result=[];
    const queue=new ShapeRecognitionQueue((source,item)=>result.push([source.length,item.geometry.type]));
    queue.configure(true);
    ink.forEach(s=>queue.add(s,profile.zoom));
    queue.flush();
    if(shape?.geometry.type!==type||result.length!==1||result[0][0]!==ink.length||result[0][1]!==type){
      failures.push([type,profiles.indexOf(profile),shape?.geometry.type,result]);
    }else{
      shape.geometry=cleanGeometry(shape.geometry);
      assert.ok(validGeometry(shape,new Map()));
      const g=resolveGeometry(shape,new Map());
      if(g.kind==='polygon')assert.equal(g.vertices.length,v.length);
      assert.equal(shape.color,ink[0].color);
      assert.equal(shape.size,4);
    }
  }
}
if(failures.length)console.log(JSON.stringify(failures));
assert.equal(failures.length,0);

let combinations=0;
for (const shapes of [false,true]) for (const calligraphy of [false,true]) {
  for (const [type,v] of Object.entries(contours)) for (const profile of profiles) {
    const ink=write(v,profile,calligraphy),converted=[];
    const queue=new ShapeRecognitionQueue((source,item)=>{
      assert.deepEqual(source.map(i=>i.id),ink.map(i=>i.id));
      converted.push(item.geometry.type);
    });
    queue.configure(shapes);
    for (const item of ink) {
      assert.equal(!!item.calligraphy,calligraphy);
      queue.pause();
      queue.add(item,profile.zoom);
    }
    queue.flush();
    assert.deepEqual(converted,shapes?[type]:[],type+' shapes='+shapes+' calligraphy='+calligraphy);
    queue.cancel();
    combinations++;
  }
}
const sample=write(radialPoints(72,28),profiles[0]);
assert.equal(recognizeShape(sample).geometry.type,'circle');
for(const brush of ['dashed','highlighter']){
  assert.equal(recognizeShape([{...sample[0],brush}]),null);
}
console.log('PASS',Object.keys(contours).length,'contours ×',profiles.length,'profiles × 4 combinations =',combinations,'cases');
