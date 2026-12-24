import test from "node:test";
import assert from "node:assert/strict";
import { makeGeometry, resolveGeometry, cleanGeometry, drawGeometry, moveGeometryHandle, geometryForDisplay } from "../lib/geometry.ts";
import { add, sub, dot, norm, mid, unit } from "../lib/geometry-vectors.ts";
import { constructionMarks, drawConstructionMarks } from "../lib/construction-marks.ts";

const near = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, a+" vs "+b);
const point = (a,b) => near(norm(sub(a,b)),0);
function resolve(item, scene) {
  const shape = resolveGeometry(item,scene);
  const marks = constructionMarks(shape.marking);
  assert.ok(marks.every(m=>m.points.flat().every(Number.isFinite)));
  return {shape, paths: kind=>marks.filter(m=>m.kind===kind).map(m=>m.points)};
}
function derived(type, handles, parent) {
  const item = makeGeometry(type,[0,0],[0,0]);
  item.geometry=cleanGeometry({type,handles,parents:parent?[parent]:undefined});
  return item;
}

test("all three vertices, reversed orientation, external altitude, changing the parent",()=>{
  const triangle = makeGeometry("triangle",[0,0],[300,240]);
  const all = new Map([[triangle.id,triangle]]);
  for (const vertex of [0,1,2]) {
    const parent={itemId:triangle.id,vertex};
    const make = type=>derived(type,[[0,0]],parent);
    const median=make("median"), altitude=make("altitude"), bisector=make("triangle-bisector");
    for (const vertices of [
      [[0,0],[280,0],[90,200]], [[0,0],[280,0],[350,-185]], [[0,0],[220,75],[50,-80]],
      [[100,260],[350,260],[100,80]],
    ]) {
      triangle.geometry.handles=vertices;
      const a=vertices[vertex], b=vertices[(vertex+1)%3], c=vertices[(vertex+2)%3];
      const ticks=resolve(median,all).paths("tick");
      assert.equal(ticks.length,2);
      for(const [i, [p,q]] of ticks.entries()) {
        near(dot(sub(q,p),sub(c,b)),0);
        point(mid(p,q),mid(i?c:b,mid(b,c)));
      }
      const bis=resolve(bisector,all);
      const [first,second]=bis.paths("arc");
      point(unit(sub(first.at(-1),a)),unit(sub(second[0],a)));
      near(norm(sub(second.at(-1),a)),norm(sub(first[0],a))*1.16);
      const direction=unit(sub(bis.shape.vertices[1],a));
      point(direction,unit(sub(first.at(-1),a)));
      near(dot(direction,unit(sub(first[0],a))),dot(direction,unit(sub(second.at(-1),a))));
      assert.equal(bis.paths("tick").length,2);
      const alt=resolve(altitude,all);
      const [p,q,r]=alt.paths("right")[0];
      near(dot(sub(p,q),sub(r,q)),0);
      near(norm(sub(p,q)),norm(sub(r,q)));
      const foot=alt.shape.vertices[1];
      point(add(p,sub(r,q)),foot);
      const external=dot(sub(b,foot),sub(c,foot))>1e-6;
      assert.equal(alt.paths("guide").length,external?1:0);
    }
    const before=resolve(median,all).paths("tick");
    all.set(triangle.id,moveGeometryHandle(triangle,(vertex+1)%3,[307,42]));
    assert.notDeepEqual(resolve(median,all).paths("tick"),before);
    all.set(triangle.id,triangle);
    assert.equal(resolve(make("midline"),all).paths("parallel").length,2);
    assert.equal(resolve(make("incircle"),all).paths("point").length,4);
    assert.equal(resolve(make("circumcircle"),all).paths("point").length,1);
  }
});

test("matching angle arcs, midpoint ticks, perpendicular symbols, tangent radius and parallel arrows",()=>{
  const segment=makeGeometry("segment",[0,0],[240,0]);
  const circle=makeGeometry("circle",[120,150],[210,150]);
  const scene=new Map([[segment.id,segment],[circle.id,circle]]);
  const edge={itemId:segment.id,edge:0};
  const get=(type,handles,parent)=>resolve(derived(type,handles,parent),scene);
  const angle=get("angle-bisector",[[110,15],[15,15],[15,110]]);
  assert.equal(angle.paths("arc").length,2);
  assert.equal(angle.paths("guide").length,1);
  for(const type of ["midpoint","perp-bisector"]){
    const g=get(type,[[0,0],[240,0]],edge);
    assert.equal(g.paths("tick").length,2);
    assert.equal(g.paths("right").length,type==="midpoint"?0:1);
  }
  for(const type of ["parallel","perpendicular"]){
    const item=makeGeometry(type,[105,90],[105,90]);
    item.geometry.source=edge;
    const g=resolve(item,scene);
    if(type==="parallel")assert.equal(g.paths("parallel").length,2);
    else assert.equal(g.paths("right").length,1);
  }
  const parent={itemId:circle.id};
  const tangent=get("tangent",[[1,0]],parent);
  assert.equal(tangent.paths("right").length,1);
  assert.deepEqual(tangent.paths("guide")[0],[[120,150],[210,150]]);
  assert.equal(get("diameter",[[210,150]],parent).paths("tick").length,2);
  assert.equal(get("radius",[[210,150]],parent).paths("point").length,1);
});

test("canvas export includes markings, fill boundaries and shared document stay intact",()=>{
  const tri=makeGeometry("triangle",[0,0],[220,180]);
  const median=derived("median",[[0,0]],{itemId:tri.id,edge:2});
  const scene=new Map([[tri.id,tri],[median.id,median]]);
  const original=structuredClone(scene);
  let count=0;
  const ctx={save(){},restore(){},setLineDash(){},beginPath(){},moveTo(){},lineTo(){},stroke(){count++}};
  const viewport={x:0,y:0,w:800,h:600};
  drawGeometry(ctx,median,scene,viewport);
  assert.equal(count,3);
  count=0;
  drawGeometry(ctx,median,scene,viewport,undefined,false);
  assert.equal(count,1);
  assert.deepEqual(scene,original);
});
function ordered(...items) {
  return new Map(items.map((item,i) => [item.id, {...item,created:i+1}]));
}
function signs(scene, item, kind) {
  return scene.get(item.id).marks.filter(m => m.kind === kind);
}
function arcPattern(scene, item) {
  const [one,two] = signs(scene,item,"arc");
  const center = scene.get(item.id).marking.origin;
  const radius = p => norm(sub(p,center));
  const profile = arc => arc.points.map(p => radius(p)-radius(arc.points[0]));
  const a = profile(one), b = profile(two);
  near(radius(two.points[0]),1.16*radius(one.points[0]));
  a.forEach((x,i) => near(x,b[i]));
  // Count the crests independently of length, rotation and radius.
  return a.filter((x,i) => x > 1e-5 && a[i-1] < x && a[i+1] < x).length;
}
function tickPattern(scene,item) {
  const [a,b] = signs(scene,item,"tick");
  assert.equal(a.points.length,b.points.length);
  for (let i = 0; i < a.points.length; i++)
    point(sub(a.points[i],a.points[0]),sub(b.points[i],b.points[0]));
  return a.points.length;
}

test("All three pairs follow actual angles and lengths when a triangle is reshaped",()=>{
  const tri = makeGeometry("triangle",[0,0],[300,260]);
  const make = type => [0,1,2].map(vertex=>derived(type,[[0,0]],{itemId:tri.id,vertex}));
  const bisectors = make("triangle-bisector"), medians = make("median");
  const all = ordered(tri,...bisectors,...medians);
  for (const [x,y,expected] of [[80,260,3],[150,260,2],[150,150*Math.sqrt(3),1],[149.999,260,3]]) {
    all.set(tri.id,moveGeometryHandle(all.get(tri.id),2,[x,260-y]));
    const display = geometryForDisplay(all);
    assert.equal(new Set(bisectors.map(i=>arcPattern(display,i))).size,expected);
    const groups=bisectors.map(i=>{
      const [a,b]=signs(display,i,"arc");
      assert.equal(a.colorIndex,b.colorIndex);
      assert.ok(Number.isInteger(a.colorIndex));
      return a.colorIndex;
    });
    assert.equal(new Set(groups).size,expected);
    assert.equal(new Set(medians.map(i=>tickPattern(display,i))).size,expected);
    const lengths=medians.map(i=>{
      const [a,b]=signs(display,i,"tick");
      assert.equal(a.colorIndex,b.colorIndex);
      assert.ok(Number.isInteger(a.colorIndex));
      return a.colorIndex;
    });
    assert.equal(new Set(lengths).size,expected);
    assert.equal(new Set([...lengths,...groups]).size,2*expected);
    assert.deepEqual(geometryForDisplay(new Map([...all].reverse())),display);
  }
});

test("Triangle and free-standing angle bisectors share signs, including reversed rays",()=>{
  const tri = makeGeometry("triangle",[0,0],[400,300]);
  const [a,b,c] = resolveGeometry(tri,new Map()).vertices;
  const bisector = derived("triangle-bisector",[[0,0]],{itemId:tri.id,vertex:0});
  const reverse = derived("angle-bisector",[c,a,b]);
  const square = derived("angle-bisector",[[0,150],[0,0],[150,0]]);
  const almost = derived("angle-bisector",[[0,150],[0,0],[150,.01]]);
  const display = geometryForDisplay(ordered(tri,square,bisector,reverse,almost));
  assert.deepEqual(signs(display,bisector,"arc"),signs(display,reverse,"arc"));
  assert.equal(new Set([square,bisector,almost].map(i=>arcPattern(display,i))).size,3);
  const angle = derived("angle",almost.geometry.handles);
  assert.ok(resolveGeometry(angle,new Map()).paths[0].length>3,"near 90 degrees is not a right angle");
});

test("Segment lengths agree across different constructions, unrelated sides and old documents",()=>{
  const tri = makeGeometry("triangle",[0,0],[300,210]);
  const median = derived("median",[[0,0]],{itemId:tri.id,edge:2});
  const edge = {itemId:tri.id,edge:0};
  const midpoint = derived("midpoint",[[0,0],[0,0]],edge);
  const normal = derived("perp-bisector",[[0,0],[0,0]],edge);
  const midline = derived("midline",[[0,0]],{itemId:tri.id,vertex:0});
  const circle = makeGeometry("circle",[0,0],[150,0]);
  const diameter = derived("diameter",[[1,0]],{itemId:circle.id});
  const other = makeGeometry("segment",[0,0],[280,0]);
  const split = derived("midpoint",[[0,0],[0,0]],{itemId:other.id,edge:0});
  const all = ordered(tri,other,split,median,midpoint,normal,midline,circle,diameter);
  const display = geometryForDisplay(all);
  const pattern = tickPattern(display,median);
  for(const i of [midpoint,normal,diameter]) assert.equal(tickPattern(display,i),pattern);
  assert.notEqual(tickPattern(display,split),pattern);
  const marks = signs(display,midline,"tick");
  assert.deepEqual(marks.slice(0,2), signs(display,median,"tick"));
  assert.notEqual(marks[0].points.length,marks[2].points.length);
  assert.notEqual(marks[0].colorIndex,marks[2].colorIndex);
  for(const i of [midpoint,normal,diameter]){
    assert.equal(signs(display,i,"tick")[0].colorIndex,marks[0].colorIndex);
    assert.ok(display.get(i.id).marks.every(m=>m.kind==="tick"||m.colorIndex===undefined));
  }
  assert.ok(signs(display,midline,"parallel").every(m=>m.colorIndex===undefined));
  const manual = derived("segment-mark",[[0,0],[0,0]],edge);
  all.set(manual.id,manual);
  const mixed = geometryForDisplay(all);
  assert.equal(mixed.get(manual.id).paths.length,1);
  assert.notEqual(tickPattern(mixed,split),2);
});

test("Parallel lines group by direction and excess families receive distinct letters",()=>{
  const pairs = [[200,0],[-200,0],[0,200],[200,100],[200,150],[200,160]].map(end=>{
    const line = makeGeometry("segment",[0,0],end);
    const parallel = makeGeometry("parallel",[130,280],[130,280]);
    parallel.geometry.source={itemId:line.id,edge:0};
    return [line,parallel];
  });
  const display = geometryForDisplay(ordered(...pairs.flat()));
  assert.deepEqual(pairs.map(([,i])=>signs(display,i,"parallel").length),[2,2,4,6,2,2]);
  for (const n of [4,5]) {
    const [a,b] = signs(display,pairs[n][1],"tag");
    assert.equal(a.text,b.text);
    assert.equal(a.text,n===4?"a":"b");
  }
});


test("manual angle equals one bisected half even at a different radius",()=>{
  const ray=derived("angle-bisector",[[140,0],[0,0],[0,80]]);
  const a=derived("angle",[[30,0],[0,0],[40,40]]);
  const b=derived("angle",[[30,0],[0,0],[40,40.1]]);
  const display=geometryForDisplay(ordered(b,ray,a));
  const key=signs(display,ray,"arc")[0].colorIndex;
  assert.equal(display.get(a.id).annotationColor,key);
  assert.notEqual(display.get(b.id).annotationColor,key);
});


test("manual equality marks, generated halves and distinct lengths share a scene palette",()=>{
  const half=derived("midpoint",[[0,0],[300,0]]);
  const marks=[150,150.0001,55,60,80,91,150].map((x,i)=> {
    const mark=derived("segment-mark",[[x,i*50],[0,i*50]]);
    mark.geometry.marks=1+i%3;
    return mark;
  });
  const scene=ordered(half,...marks);
  const display=geometryForDisplay(scene);
  const keys=marks.map(mark=>display.get(mark.id).annotationColor);
  assert.equal(keys[0],keys.at(-1));
  assert.equal(keys[0],signs(display,half,"tick")[0].colorIndex);
  assert.equal(new Set(keys).size,6);
  assert.deepEqual(geometryForDisplay(new Map([...scene].reverse())),display);
  for(const [i,mark] of marks.entries())assert.equal(display.get(mark.id).paths.length,1+i%3);
});

test("PNG export restores the original ink for right angles and parallel arrows",()=>{
  const stroke="#123456",colors=[];
  const ctx={lineWidth:2,strokeStyle:stroke,fillStyle:stroke,save(){},restore(){},beginPath(){},
    setLineDash(){},moveTo(){},lineTo(){},stroke(){colors.push(this.strokeStyle);}};
  const marks=constructionMarks({kind:"halves",a:[0,0],b:[100,0],perpendicular:true});
  drawConstructionMarks(ctx,marks);
  assert.equal(colors[0],colors[1]);
  assert.notEqual(colors[0],stroke);
  assert.equal(colors[2],stroke);
});
