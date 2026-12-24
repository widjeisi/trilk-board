import test from "node:test";
import assert from "node:assert/strict";
import { makeGeometry, resolveGeometry, TRIANGLE_TOOLS } from "../lib/geometry.ts";
import { resizeImage, imageCorners } from "../lib/image-geometry.ts";

const close = (a,b) => assert.ok(Math.abs(a-b) < 1e-6, a+" != "+b);
const samePoint = (a,b) => {close(a[0],b[0]);close(a[1],b[1]);};
const lerp = (a,b,f) => a.map((x,i)=>x+f*(b[i]-x));

for (const corner of [0,1,2,3]) {
  test("Image corner "+corner+" preserves the opposite anchor and aspect ratio across drag reversal",()=>{
    for (const [w,h] of [[1,1],[4096,1],[1,4096],[275,170],[850,850],[10,9999]]) {
      const image = Object.freeze({x:-105.4,y:273.6,w,h});
      const corners = imageCorners(image);
      const opposite = (corner+2)%4;
      for (const scale of [-2,0,0.001,0.2,1,4,15000]) {
        const target = lerp(corners[opposite],corners[corner],scale);
        const modified = resizeImage(image,corner,target);
        samePoint(imageCorners(modified)[opposite],corners[opposite]);
        close(modified.w/modified.h,w/h);
        assert.ok(Math.min(modified.w,modified.h)>=1-1e-8);
        assert.ok(Math.max(modified.w,modified.h)<=10000+1e-8);
        if (Math.min(w,h)*scale>=8 && Math.max(w,h)*scale<=10000)
          samePoint(imageCorners(modified)[corner],target);
      }
    }
  });
}

// The same construction on a transformed parent must follow its vertices.
// Compare against an independent similarity transformation, including reflections.
const shapes = [
  [[0,0],[200,0],[58,140]], [[0,0],[100,0],[-57,52]],
  [[0,0],[105,0],[0,65]], [[0,0],[180,0],[90,90*Math.sqrt(3)]],
];
function resolve(type,vertex,points) {
  const triangle = makeGeometry("triangle",[0,0],[200,200]);
  triangle.geometry.handles = points;
  const child = {...makeGeometry(type,[0,0],[0,0]),geometry:{
    type,parents:[{itemId:triangle.id,vertex}],handles:[[0,0]],
  }};
  return resolveGeometry(child,new Map([[triangle.id,triangle],[child.id,child]]));
}
for (const type of TRIANGLE_TOOLS) {
  test(type+" follows rotations, reflections, translation, rescaling and all three vertices",()=>{
    for (const triangle of shapes) for (const i of [0,1,2]) {
      const source = resolve(type,i,triangle);
      assert.ok(source);
      for (const angle of [-1.4,0,0.34,Math.PI]) for (const sign of [-1,1]) for (const scale of [0.3,7]) {
        const c = Math.cos(angle)*scale, s = Math.sin(angle)*scale;
        const transform = ([x,y])=>[c*x-s*y*sign+273.5,s*x+c*y*sign-180.25];
        const resolved = resolve(type,i,triangle.map(transform));
        assert.equal(resolved?.kind,source.kind);
        assert.equal(resolved.vertices.length,source.vertices.length);
        if (source.kind==="circle") {
          // Vertex 1 is a display handle on the horizontal radius, not a parent vertex.
          const [center,handle] = resolved.vertices;
          samePoint(center, transform(source.vertices[0]));
          close(resolved.radius,source.radius*scale);
          samePoint(handle,[center[0]+resolved.radius,center[1]]);
        } else {
          for(const [j,v] of source.vertices.entries()) samePoint(resolved.vertices[j],transform(v));
        }
      }
    }
  });
}
