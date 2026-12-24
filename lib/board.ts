import {bufferEntry, oldestToRemove} from "./ink-buffer.ts";
export {oldestToRemove} from "./ink-buffer.ts";
import {drawCalligraphy,usesCalligraphy} from "./calligraphy.ts";
import type {GeoSpec} from "./geometry";
import {cachedStroke,traceStroke} from "./stroke-path.ts";
export {traceStroke} from "./stroke-path.ts";
export type Point = [number, number, number];
export type BoardItem = {
  id: string; kind: "stroke"|"text"|"note"|"rect"|"ellipse"|"arrow"|"geometry"|"image"|"fill";
  x: number; y: number; w?: number; h?: number; text?: string; color: string;
  // Old text records have a placeholder width. Only aligned text uses it for wrapping.
  align?: "left" | "center" | "right";
  italic?: boolean;
  underline?: boolean;
  // Mixed formatting only. Each pair ends at an exclusive UTF-16 offset in text.
  runs?: [end: number, flags: number][];
  size: number; points?: Point[]; bold?: boolean; created?: number; pressure?: boolean; brush?: "pen"|"highlighter"|"dashed";
  smoothing?: number; calligraphy?: boolean; printed?: boolean; math?: boolean; alternatives?: string[];
  paths?: [number,number][][]; fill?: string; fillOpacity?: number;
  previewBase?:number; previewGeneration?:number;
  fading?: number|null; version?: number; geometry?: GeoSpec; commit?: string; assetId?: string;
};
export const DEFAULT_BOARD_TITLE = "Новая доска";
export const BLUE = "#2d50ff";
export const COLORS = [BLUE,"#15223e","#ef7d64","#8a72d9","#50a68d","#e4b749",
  "#cf2858","#db6a12","#77a418","#008a97","#1889e2","#ab4fb4"];
// Preview the same eviction before a server round trip. Keep underlying items
// intact until sync confirms the write, so a rejected save cannot lose old ink.
export function bufferedItems(items:Map<string,BoardItem>,limit:number,streamed:BoardItem[]=[]){
  const all=streamed.length?new Map(items):items;
  for(const item of streamed) all.set(item.id,item);
  const entries=Array.from(all.values(),bufferEntry);
  const hidden=new Set(oldestToRemove(entries,limit));
  const visible=hidden.size?new Map(items):items;
  for(const id of hidden) visible.delete(id);
  return {visible,hidden};
}
export function seedItems(language: "ru" | "en" = "ru"):BoardItem[] {
  const en = language === "en";
  return [
    {id:"welcome-eyebrow",kind:"text",x:295,y:163,text:en ? "A SPACE FOR YOUR NEXT IDEA" : "МЕСТО ДЛЯ ВАШИХ СЛЕДУЮЩИХ ИДЕЙ",color:"#76839b",size:11,bold:true},
    {id:"welcome-title",kind:"text",x:291,y:199,text:en ? "Think freely.\nCreate together." : "Думайте свободно.\nСоздавайте вместе.",color:"#15223e",size:50,bold:true},
    {id:"welcome-subtitle",kind:"text",x:295,y:338,text:en ? "An infinite canvas for your ideas." : "Бесконечный холст. Только вы и ваши идеи.",color:"#7a869b",size:16},
    {id:"note-1",kind:"note",x:297,y:422,w:215,h:192,text:en ? "01\nStart with an idea\n\nWrite, draw or add\na sticky note." : "01\nНачните с мысли\n\nНапишите, нарисуйте\nили добавьте стикер.",color:"#e9eeff",size:17},
    {id:"note-2",kind:"note",x:552,y:439,w:215,h:192,text:en ? "02\nInvite others\n\nShare a link to\nwork together." : "02\nПригласите других\n\nОдна ссылка —\nобщее пространство.",color:"#fff6d9",size:17},
    {id:"note-3",kind:"note",x:807,y:422,w:215,h:192,text:en ? "03\nMake room\n\nOlder objects move\nto the reserve." : "03\nМесто для нового\n\nСтарое уходит.\nИдеи остаются.",color:"#e6f1ed",size:17},
    {id:"welcome-caption",kind:"text",x:430,y:696,text:en ? "Move, edit or add to anything on this board" : "Здесь всё можно двигать, менять и дополнять",color:"#8c97ab",size:13},
    {id:"welcome-line",kind:"stroke",x:0,y:0,color:BLUE,size:3,points:Array.from({length:100},(_,i)=>[296+i*3.7,318+Math.sin(i/34)*3,.55] as Point)},
    {id:"welcome-arrow",kind:"stroke",x:0,y:0,color:BLUE,size:2.5,points:[[1050,461,.5],[1080,450,.5],[1103,424,.5],[1114,390,.5],[1114,367,.5],[1105,379,.5],[1114,367,.5],[1125,380,.5]]},
    {id:"welcome-pencil",kind:"text",x:1054,y:321,text:en ? "try drawing\nsomething here" : "попробуйте\nнарисовать что-нибудь",color:BLUE,size:13},
  ];
}
type InputState={raw:Point;filtered:Point;length:number;zoom:number};
const inputStates=new WeakMap<Point[],InputState>();
/** Integrate a spatial low-pass filter along regular raw segments; bypass large jumps for an immediate tip. */
export function appendStrokePoint(points:Point[],next:Point,zoom=1,finish=false){
 const prev=points.at(-1);if(!prev){points.push([next[0],next[1],.5]);return;}
 if(finish){if(next[0]!==prev[0]||next[1]!==prev[1])points.push([next[0],next[1],.5]);inputStates.delete(points);return;}
 let state=inputStates.get(points);if(!state||state.length!==points.length||state.zoom!==zoom){state={raw:prev,filtered:prev,length:points.length,zoom};inputStates.set(points,state);}
 const dx=next[0]-state.raw[0],dy=next[1]-state.raw[1],length=Math.hypot(dx,dy)*zoom;if(!length)return;
 let filtered:Point=[next[0],next[1],.5];
 if(length<48){const decay=Math.exp(-length/2.5),gain=-2.5*Math.expm1(-length/2.5)/length;filtered=[next[0]+(state.filtered[0]-state.raw[0])*decay-dx*gain,next[1]+(state.filtered[1]-state.raw[1])*decay-dy*gain,.5];}
 state.raw=[next[0],next[1],.5];state.filtered=filtered;
 if(Math.hypot(filtered[0]-prev[0],filtered[1]-prev[1])*zoom>=.1)points.push(filtered);
 state.length=points.length;
}
export function drawStroke(ctx:CanvasRenderingContext2D,item:BoardItem,opacity=1,darkSurface=false){
 const points=item.points;if(!points?.length)return;ctx.save();ctx.translate(item.x,item.y);
 const marker=item.brush==='highlighter';
 ctx.globalAlpha=opacity*(marker ? (darkSurface ? .45 : .24) : 1);
 ctx.strokeStyle=item.color;ctx.fillStyle=item.color;ctx.lineWidth=item.size;ctx.lineCap='round';ctx.lineJoin='round';
 if(usesCalligraphy(item)){drawCalligraphy(ctx,item);ctx.restore();return;}
 if(marker)ctx.globalCompositeOperation=darkSurface?'screen':'multiply';
 if(item.brush==='dashed')ctx.setLineDash([item.size*3,item.size*2]);
 if(points.length===1){ctx.beginPath();ctx.arc(points[0][0],points[0][1],item.size/2,0,Math.PI*2);ctx.fill();}
 else{const path=cachedStroke(points,item.smoothing);if(path)ctx.stroke(path);else{ctx.beginPath();traceStroke(ctx,points,item.smoothing);ctx.stroke();}}ctx.restore();
}
