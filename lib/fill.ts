import type {BoardItem,Point} from './board';
import {simplifyPoints} from './stroke-codec.ts';
type XY=[number,number];
export const MAX_FILL_POINTS=16384,MAX_FILL_PIXELS=1800000;
export function cleanFillPaths(raw:unknown):XY[][]{
 if(!Array.isArray(raw)||!raw.length||raw.length>256)throw Error('Некорректная заливка');let total=0;
 return raw.map(path=>{if(!Array.isArray(path)||path.length<3||(total+=path.length)>MAX_FILL_POINTS)throw Error('Слишком сложная заливка');return path.map(p=>{if(!Array.isArray(p)||p.length!==2||!p.every(v=>typeof v==='number'&&Number.isFinite(v)&&Math.abs(v)<1e7))throw Error('Некорректный контур');return [p[0],p[1]];});});
}
export function insidePaths(paths:XY[][],x:number,y:number){
 let inside=false;for(const path of paths)for(let i=0,j=path.length-1;i<path.length;j=i++){
  const a=path[i],b=path[j];if((a[1]>y)!==(b[1]>y)&&x<(b[0]-a[0])*(y-a[1])/(b[1]-a[1])+a[0])inside=!inside;
 }return inside;
}
export function fillPathData(paths:XY[][]){return paths.map(path=>path.map((p,i)=>`${i?'L':'M'}${p[0]} ${p[1]}`).join('')+'Z').join('');}
export function drawFill(ctx:CanvasRenderingContext2D,item:BoardItem){
 ctx.save();ctx.translate(item.x,item.y);ctx.globalAlpha=item.fillOpacity??.25;ctx.fillStyle=item.color;ctx.beginPath();
 for(const path of item.paths||[]){path.forEach((p,i)=>i?ctx.lineTo(p[0],p[1]):ctx.moveTo(p[0],p[1]));ctx.closePath();}ctx.fill('evenodd');ctx.restore();
}
/** Four-connected flood with bounded memory. Outside/edge-connected regions are rejected. */
export function floodRegion(blocked:Uint8Array,width:number,height:number,x:number,y:number,bleed=false):XY[][]|null{
 const length=width*height;x=Math.floor(x);y=Math.floor(y);
 if(!Number.isInteger(width)||!Number.isInteger(height)||width<3||height<3||length>MAX_FILL_PIXELS||blocked.length!==length||x<0||y<0||x>=width||y>=height)return null;
 const start=y*width+x;if(blocked[start])return null;
 const mask=new Uint8Array(length),queue=new Int32Array(length);let read=0,write=1;queue[0]=start;mask[start]=1;const neighbors=[-1,1,-width,width];
 while(read<write){const p=queue[read++],xx=p%width,yy=Math.floor(p/width);if(xx===0||yy===0||xx===width-1||yy===height-1)return null;
  for(const delta of neighbors){const n=p+delta;if(!blocked[n]&&!mask[n]){mask[n]=1;queue[write++]=n;}}
 }
 if(write<4)return null;
 // Extend one raster pixel underneath the boundary stroke, hiding antialias seams.
 if(bleed){const original=write;for(let n=0;n<original;n++)for(const delta of neighbors){const p=queue[n]+delta;if(!mask[p]){mask[p]=1;queue[write++]=p;}}}
 return tracePixels(mask,width,height,queue,write);
}

/** Trace every painted component, including disconnected parts of an earlier fill. */
export function tracePixels(mask:Uint8Array,width:number,height:number,queue?:Int32Array,write=0):XY[][]|null{
 if(width*height>MAX_FILL_PIXELS||mask.length!==width*height)return null;
 if(!queue){
  queue=new Int32Array(mask.length);
  for(let i=0;i<mask.length;i++)if(mask[i])queue[write++]=i;
 }
 // Directed pixel edges keep the filled area to the right. This retains holes.
 const stride=width+1,edges=new Map<number,number>();let edgeCount=0;
 const add=(xx:number,yy:number,d:number)=>{const key=yy*stride+xx;edges.set(key,(edges.get(key)||0)|(1<<d));edgeCount++;};
 for(let n=0;n<write;n++){const p=queue[n],xx=p%width,yy=Math.floor(p/width);
  if(yy===0||!mask[p-width])add(xx,yy,0);if(xx===width-1||!mask[p+1])add(xx+1,yy,1);if(yy===height-1||!mask[p+width])add(xx+1,yy+1,2);if(xx===0||!mask[p-1])add(xx,yy+1,3);
  if(edgeCount>100000)return null;
 }
 const offsets=[1,stride,-1,-stride],paths:XY[][]=[];let count=0;
 while(edges.size){const start=edges.keys().next().value!;let at=start,previous=-1;const path:Point[]=[];
  do{const options=edges.get(at)||0,order=previous<0?[0,1,2,3]:[(previous+1)%4,previous,(previous+3)%4,(previous+2)%4],direction=order.find(d=>options&(1<<d));if(direction===undefined)return null;
   const xx=at%stride,yy=Math.floor(at/stride);if(previous<0||direction!==previous)path.push([xx,yy,.5]);
   const rest=options&~(1<<direction);if(rest)edges.set(at,rest);else edges.delete(at);at+=offsets[direction];previous=direction;
  }while(at!==start);
  // Split the closed ring at a distant vertex so RDP preserves both arcs.
  let far=1;for(let i=2;i<path.length;i++)if(Math.hypot(path[i][0]-path[0][0],path[i][1]-path[0][1])>Math.hypot(path[far][0]-path[0][0],path[far][1]-path[0][1]))far=i;
  const simple=[...simplifyPoints(path.slice(0,far+1),.55),...simplifyPoints([...path.slice(far),path[0]],.55).slice(1,-1)].map(p=>[p[0],p[1]] as XY);
  if(simple.length>=3){paths.push(simple);count+=simple.length;}if(count>MAX_FILL_POINTS||paths.length>256)return null;
 }return paths.length?paths:null;
}
