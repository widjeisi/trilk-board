import assert from "node:assert/strict";
import test from "node:test";
import { makeGeometry, resolveGeometry } from "../lib/geometry.ts";
import { cleanFillPaths, insidePaths } from "../lib/fill.ts";
import { planFill } from "../lib/region-fill.ts";

const palette = "#ef7d64";
const viewport = {x: 100, y: 190, w: 240, h: 150};
const map = items => new Map(items.map(item => [item.id, item]));
const fill = (items,p) => planFill(map(items), p, viewport, 3, palette, 0.5);
const inside = (item,[x,y]) => insidePaths(item.paths, x-item.x, y-item.y);
const annotation = (type, parent, vertex = 2) => ({
  ...makeGeometry(type,[0,0],[0,0]),
  geometry: { type, handles: [[0,0]], parents: [{itemId:parent.id,vertex}] },
});

test("Cuts follow the resolved triangle beyond the viewport, in either item order", () => {
  for (const kind of ["triangle","triangle-equilateral","triangle-isosceles","triangle-right"]) {
    const triangle = makeGeometry(kind, [0,0],[400,300]);
    for (const type of ["altitude","median","triangle-bisector","midline"]) {
      const index = kind === "triangle-right" ? 0 : 2;
      const line = annotation(type,triangle,index), scene = [triangle,line];
      const vertices = resolveGeometry(triangle,map(scene)).vertices;
      const [a,b] = resolveGeometry(line,map(scene)).vertices;
      const side = i => vertices[(index+i)%3];
      const sample = v => v.map((x,j)=>(a[j]+b[j]+x)/3);
      const points = [sample(side(type === "midline" ? 0 : 1)),sample(side(2))];
      for (const i of [0,1]) {
        const {upserts,removeIds} = fill(i ? scene : [line,triangle],points[i]);
        assert.equal(removeIds.length,0);
        assert.equal(upserts.length,1);
        const item = upserts[0];
        assert.equal(item.kind,"fill");
        cleanFillPaths(item.paths);
        assert.equal(inside(item,points[i]),true);
        assert.equal(inside(item,points[1-i]),false);
        const recolor = fill([...scene,item],points[i]);
        assert.equal(recolor.upserts.length,1);
        assert.equal(recolor.upserts[0].id,item.id);
        const other = fill([...scene,item],points[1-i]);
        assert.equal(other.upserts.length,1);
        assert.notEqual(other.upserts[0].id,item.id);
      }
    }
  }
});

test("Old color remains on the other side, and boundary clicks do not repaint a triangle", () => {
  const shape = {...makeGeometry("triangle-isosceles",[0,0],[400,300]),fill:"#2d50ff",fillOpacity:0.25};
  const altitude = annotation("altitude",shape);
  const items = [shape,altitude];
  const click = [145,230];
  const {upserts} = fill(items,click);
  assert.equal(upserts.length,3);
  assert.equal(upserts[0].fill,undefined);
  assert.equal(upserts[1].color,shape.fill);
  assert.equal(upserts[1].fillOpacity,0.25);
  assert.ok(inside(upserts[1],[280,230]) && !inside(upserts[1],click));
  assert.ok(inside(upserts[2],click) && !inside(upserts[2],[280,230]));
  assert.equal(fill(items,[200,230]),null);
  assert.equal(fill([shape],click).upserts[0].fill,palette);
  assert.equal(fill([shape,annotation("centroid",shape)],click).upserts[0].kind,"geometry");
});

test("Two crossing lines isolate one cell without extending a tangent", () => {
  const box = makeGeometry("rectangle",[0,0],[400,300]);
  const cuts = [makeGeometry("segment",[0,150],[400,150]),makeGeometry("line",[200,10],[200,50])];
  const {upserts:[cell]} = fill([box,...cuts],[150,230]);
  assert.ok(inside(cell,[130,260]));
  for (const point of [[310,220],[110,90],[310,90]]) assert.ok(!inside(cell,point));
  const tangent = makeGeometry("line",[0,0],[400,0]);
  assert.equal(fill([box,tangent],[150,230]).upserts[0].id,box.id);
});
