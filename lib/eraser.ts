import type {BoardItem} from './board';
import {resolveGeometry,lineDistance,sub,cross,norm,type XY,type ItemMap} from './geometry.ts';
import {bounds} from './selection.ts';
import {insidePaths} from './fill.ts';
function near(a:XY,b:XY,c:XY,d:XY,r:number){const u=sub(b,a),v=sub(d,c),den=cross(u,v);if(Math.abs(den)>1e-9){const q=sub(c,a),t=cross(q,v)/den,s=cross(q,u)/den;if(t>=0&&t<=1&&s>=0&&s<=1)return true;}return Math.min(lineDistance(a,c,d),lineDistance(b,c,d),lineDistance(c,a,b),lineDistance(d,a,b))<=r;}
const strokePaths=new WeakMap<BoardItem,XY[]>();
const strokeBoxes=new WeakMap<BoardItem,ReturnType<typeof bounds>>();
function boxHit(item:BoardItem,a:XY,b:XY,r:number,all:ItemMap){let box=strokeBoxes.get(item);if(!box){box=bounds(item,all);if(item.kind==='stroke')strokeBoxes.set(item,box);}return Math.max(a[0],b[0])+r>=box.x&&Math.min(a[0],b[0])-r<=box.x+box.w&&Math.max(a[1],b[1])+r>=box.y&&Math.min(a[1],b[1])-r<=box.y+box.h;}
function edgesHit(points:XY[],a:XY,b:XY,r:number,closed=false){return points.some((p,i)=>i>0&&near(a,b,points[i-1],p,r))||(closed&&points.length>2&&near(a,b,points.at(-1)!,points[0],r));}
function ellipsePoints(center:XY,rx:number,ry:number,rotation=0):XY[]{const c=Math.cos(rotation),s=Math.sin(rotation);return Array.from({length:96},(_,i)=>{const t=i*Math.PI*2/96,x=Math.cos(t)*rx,y=Math.sin(t)*ry;return[center[0]+x*c-y*s,center[1]+x*s+y*c];});}
function inside(point:XY,polygon:XY[]){let hit=false;for(let i=0,j=polygon.length-1;i<polygon.length;j=i++){const a=polygon[i],b=polygon[j];if((a[1]>point[1])!==(b[1]>point[1])&&point[0]<(b[0]-a[0])*(point[1]-a[1])/(b[1]-a[1])+a[0])hit=!hit;}return hit;}
/** A swept round eraser touches ink boundaries; empty polygon interiors stay untouched. */
export function eraserHits(all:ItemMap,a:XY,b:XY,radius:number):string[]{
 const ids:string[]=[];
 for(const item of all.values()){
  if(item.fading)continue;const r=radius+item.size/2;
  if(item.kind==='geometry'){
   const g=resolveGeometry(item,all);if(!g)continue;let touched=false;
   if(g.kind==='line'){const u=sub(g.vertices[1],g.vertices[0]),pa=cross(u,sub(a,g.vertices[0])),pb=cross(u,sub(b,g.vertices[0]));touched=pa*pb<=0||Math.min(Math.abs(pa),Math.abs(pb))<=r*norm(u);}
   else if(!boxHit(item,a,b,r,all))continue;
   else if(g.kind==='circle'){const c=g.vertices[0],d=lineDistance(c,a,b),max=Math.max(norm(sub(a,c)),norm(sub(b,c)));touched=d<=g.radius!+r&&(!!item.fill||max>=g.radius!-r);}
   else if(g.kind==='point')touched=lineDistance(g.vertices[0],a,b)<=radius+Math.max(3,item.size+1);
   else if(g.paths)touched=g.paths.some(path=>edgesHit(path,a,b,r));
   else{const points=g.kind==='ellipse'?ellipsePoints(g.vertices[0],...g.radii!,g.rotation):g.vertices;touched=edgesHit(points,a,b,r,g.kind==='polygon'||g.kind==='ellipse')||!!item.fill&&(inside(a,points)||inside(b,points));}
   if(g.label){const p=g.label.at;touched||=near(a,b,[p[0]-g.label.text.length*4,p[1]-7],[p[0]+g.label.text.length*4,p[1]-7],radius+7);}
   if(touched)ids.push(item.id);continue;
  }
  if(!['stroke','fill','arrow','rect','ellipse'].includes(item.kind)&&!(item.kind==='text'&&item.printed))continue;
  if(!boxHit(item,a,b,r,all))continue;let touched=false;
  if(item.kind==='stroke'){let p=strokePaths.get(item);if(!p){p=(item.points||[]).map(p=>[p[0]+item.x,p[1]+item.y] as XY);strokePaths.set(item,p);}touched=p.length===1?lineDistance(p[0],a,b)<=r:edgesHit(p,a,b,r);}
  else if(item.kind==='fill'){const p=(item.paths||[]).map(path=>path.map(p=>[p[0]+item.x,p[1]+item.y] as XY));touched=insidePaths(item.paths||[],a[0]-item.x,a[1]-item.y)||insidePaths(item.paths||[],b[0]-item.x,b[1]-item.y)||p.some(path=>edgesHit(path,a,b,r,true));}
  else if(item.kind==='arrow'){const end:XY=[item.x+(item.w||0),item.y+(item.h||0)],angle=Math.atan2(item.h||0,item.w||0);touched=near(a,b,[item.x,item.y],end,r)||[-.5,.5].some(delta=>near(a,b,end,[end[0]-12*Math.cos(angle+delta),end[1]-12*Math.sin(angle+delta)],r));}
  else{const box=bounds(item,all),p=item.kind==='ellipse'?ellipsePoints([box.x+box.w/2,box.y+box.h/2],box.w/2,box.h/2):[[box.x,box.y],[box.x+box.w,box.y],[box.x+box.w,box.y+box.h],[box.x,box.y+box.h]] as XY[];touched=edgesHit(p,a,b,r,true)||!!item.fill&&(inside(a,p)||inside(b,p))||item.kind==='text';}
  if(touched)ids.push(item.id);
 }return ids;
}
