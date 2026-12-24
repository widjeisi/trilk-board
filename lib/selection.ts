import {noteLayout,textLayout} from "./note-layout.ts";
import type {BoardItem} from './board';
import {geometryBounds,resolveGeometry,geometryPositionDependencies,type ItemMap,type Rect,type XY} from './geometry.ts';
const localBounds=new WeakMap<NonNullable<BoardItem['points']>,Rect & {length:number}>()
export function bounds(i:BoardItem,all:ItemMap=new Map()):Rect{
 if(i.kind==='geometry')return geometryBounds(i,all);
 if(i.kind==='stroke'){
   const points=i.points
   if(!points?.length)return {x:i.x,y:i.y,w:0,h:0}
   let box=localBounds.get(points)
   if(!box||box.length!==points.length){
     let minX=Infinity,minY=Infinity,maxX=-Infinity,maxY=-Infinity
     for(const [x,y] of points){
       minX=Math.min(minX,x);minY=Math.min(minY,y)
       maxX=Math.max(maxX,x);maxY=Math.max(maxY,y)
     }
     box={x:minX,y:minY,w:maxX-minX,h:maxY-minY,length:points.length}
     localBounds.set(points,box)
   }
   return {x:i.x+box.x,y:i.y+box.y,w:box.w,h:box.h}
 }
 if(i.kind==="text"&&!i.printed){
   const {width,height}=textLayout(i)
   return {x:i.x,y:i.y,w:width,h:height}
 }
 const w=i.w??(i.kind==="note"?215:0)
 const h=i.kind==='note'?noteLayout(i).height:i.h??i.size*1.3
 return{x:i.x+Math.min(0,w),y:i.y+Math.min(0,h),w:Math.abs(w),h:Math.abs(h)};
}
export function selectionRect(a:XY,b:XY):Rect{return{x:Math.min(a[0],b[0]),y:Math.min(a[1],b[1]),w:Math.abs(b[0]-a[0]),h:Math.abs(b[1]-a[1])};}
export function contains(rect:Rect,p:XY,padding=0){return p[0]>=rect.x-padding&&p[0]<=rect.x+rect.w+padding&&p[1]>=rect.y-padding&&p[1]<=rect.y+rect.h+padding;}
export function enclosedIds(all:ItemMap,rect:Rect){
 const ids:string[]=[];for(const item of all.values()){
  if(item.fading)continue;
  // Infinite construction lines cannot fit completely inside a finite frame.
  if(item.kind==='geometry'&&resolveGeometry(item,all)?.kind==='line')continue;
  const b=bounds(item,all),pad=item.kind==='stroke'||item.kind==='geometry'?item.size/2:0;
  if(contains(rect,[b.x-pad,b.y-pad])&&contains(rect,[b.x+b.w+pad,b.y+b.h+pad]))ids.push(item.id);
 }return ids;
}
export function selectionBounds(items:BoardItem[],all:ItemMap):Rect|null{
 if(!items.length)return null;const bb=items.map(i=>bounds(i,all)),x=Math.min(...bb.map(b=>b.x)),y=Math.min(...bb.map(b=>b.y));return{x,y,w:Math.max(...bb.map(b=>b.x+b.w))-x,h:Math.max(...bb.map(b=>b.y+b.h))-y};
}
/** Anchors outside the selection must not silently detach or stretch a construction. */
export function canMoveSelection(items:BoardItem[]){const ids=new Set(items.map(i=>i.id));return items.every(i=>geometryPositionDependencies(i.geometry).every(id=>ids.has(id)));}
export function translateSelection(items:BoardItem[],dx:number,dy:number){return items.map(item=>({...item,x:item.x+dx,y:item.y+dy}));}
