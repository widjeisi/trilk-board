import type {Point} from './board';
type CurveTarget=Pick<CanvasRenderingContext2D,'moveTo'|'bezierCurveTo'>|Path2D;
const BASE_STEP=5,MAX_SAMPLES=16384;
export function smoothingStep(value:unknown){return typeof value==='number'&&Number.isFinite(value)&&value>=.5&&value<=64?value:BASE_STEP;}
type Samples={points:Point[];carry:number};
function distance(a:Point,b:Point){return Math.hypot(a[0]-b[0],a[1]-b[1]);}
function stepFor(total:number,base:number){let step=base;while(total/step>(MAX_SAMPLES-4)/2)step*=2;return step;}
function appendSamples(state:Samples,a:Point,b:Point,step:number){
 const length=distance(a,b);if(!length)return;let at=step-state.carry;
 for(;at<=length;at+=step){const t=at/length;state.points.push([a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t,.5]);}
 state.carry=length-(at-step);if(state.carry<1e-9)state.carry=0;
}
function tangent(points:Point[],index:number,axis:0|1){
 const value=points[index][axis];if(index===0)return points[1][axis]-value;if(index===points.length-1)return value-points[index-1][axis];
 const left=value-points[index-1][axis],right=points[index+1][axis]-value;return left*right<=0?0:2*left*right/(left+right);
}
function appendCurve(state:Samples,points:Point[],index:number,step:number){
 const a=points[index],b=points[index+1],c=[a[0]+tangent(points,index,0)/3,a[1]+tangent(points,index,1)/3],d=[b[0]-tangent(points,index+1,0)/3,b[1]-tangent(points,index+1,1)/3];
 const pieces=Math.max(2,Math.min(128,Math.ceil(distance(a,b)/step)));let prev=a;
 for(let i=1;i<=pieces;i++){const t=i/pieces,u=1-t,next:Point=i===pieces?b:[u*u*u*a[0]+3*u*u*t*c[0]+3*u*t*t*d[0]+t*t*t*b[0],u*u*u*a[1]+3*u*u*t*c[1]+3*u*t*t*d[1]+t*t*t*b[1],.5];appendSamples(state,prev,next,step);prev=next;}
}
function sample(points:Point[],step:number){
 const state:Samples={points:points.length?[points[0]]:[],carry:0};
 for(let i=0;i<points.length-1;i++)appendCurve(state,points,i,step);return state;
}
function totalLength(points:Point[],from=1){let total=0;for(let i=from;i<points.length;i++)total+=distance(points[i-1],points[i]);return total;}
function withEnd(samples:Point[],end:Point){return samples.length>0&&distance(samples[samples.length-1],end)>1e-8;}
// Uniform cubic B-spline spans, with repeated endpoints. Both tangent and curvature
// stay continuous; convex combinations keep spans within nearby sample bounds.
function span(target:CurveTarget,points:Point[],end:Point,index:number,tail=false,extra:Point[]=[]){
 const length=points.length+extra.length+(tail?1:0),at=(i:number):Point=>i<0?points[0]:i>=length?end:i<points.length?points[i]:i<points.length+extra.length?extra[i-points.length]:end;
 // A symmetric binomial pass removes residual wobble without adding a temporal
 // delay. Clamp only the original endpoints; the following B-spline stays C2.
 const filtered=(i:number):Point=>{if(i<=0)return at(0);if(i>=length-1)return end;const a=at(i-2),b=at(i-1),c=at(i),d=at(i+1),e=at(i+2);
  const turn=(p:Point,q:Point,r:Point)=>(q[0]-p[0])*(r[1]-q[1])-(q[1]-p[1])*(r[0]-q[0]),left=turn(a,b,c),middle=turn(b,c,d),right=turn(c,d,e),gain=left*middle>0&&middle*right>0?.1:1;
  return[c[0]+gain*((a[0]+4*b[0]+6*c[0]+4*d[0]+e[0])/16-c[0]),c[1]+gain*((a[1]+4*b[1]+6*c[1]+4*d[1]+e[1])/16-c[1]),.5];};
 const b=filtered(index+1),c=filtered(index+2),d=filtered(index+3);
 target.bezierCurveTo((2*b[0]+c[0])/3,(2*b[1]+c[1])/3,(b[0]+2*c[0])/3,(b[1]+2*c[1])/3,(b[0]+4*c[0]+d[0])/6,(b[1]+4*c[1]+d[1])/6);
}
export function traceStroke(target:CurveTarget,points:Point[],smoothing?:number){
 if(!points.length)return;const {points:knots}=sample(points,stepFor(totalLength(points),smoothingStep(smoothing))),end=points[points.length-1],tail=withEnd(knots,end),length=knots.length+(tail?1:0);
 target.moveTo(points[0][0],points[0][1]);if(length<2)return;
 for(let i=-2;i<length-2;i++)span(target,knots,end,i,tail);
 // Last clamped span ends exactly at the original endpoint.
 span(target,knots,end,length-2,tail);
}
type Cache={rawLength:number;total:number;step:number;base:number;samples:Samples;sourceBuilt:number;built:number;main:Path2D;full:Path2D};
const paths=new WeakMap<Point[],Cache>();
export function cachedStroke(points:Point[],smoothing?:number):Path2D|null{
 if(typeof Path2D==='undefined')return null;const base=smoothingStep(smoothing);let cache=paths.get(points);if(cache?.rawLength===points.length&&cache.base===base)return cache.full;
 const fresh=!cache||cache.rawLength>points.length||cache.base!==base,total=fresh?totalLength(points):cache!.total+totalLength(points,cache!.rawLength),step=stepFor(total,base);
 if(fresh||cache!.step!==step){const main=new Path2D();main.moveTo(points[0][0],points[0][1]);cache={rawLength:1,total,step,base,samples:{points:[points[0]],carry:0},sourceBuilt:0,built:-2,main,full:main};paths.set(points,cache);}
 for(let i=cache!.sourceBuilt;i<points.length-2;i++)appendCurve(cache!.samples,points,i,step);
 cache!.sourceBuilt=Math.max(0,points.length-2);
 const extension:Samples={points:[],carry:cache!.samples.carry};if(points.length>1)appendCurve(extension,points,points.length-2,step);
 const knots=cache!.samples.points,extra=extension.points,end=points[points.length-1],tail=withEnd(extra.length?extra:knots,end),length=knots.length+extra.length+(tail?1:0);
 for(let i=cache!.built;i<knots.length-5;i++)span(cache!.main,knots,knots[knots.length-1],i);
 cache!.built=Math.max(-2,knots.length-5);cache!.rawLength=points.length;cache!.total=total;cache!.full=new Path2D(cache!.main);
 if(length>1)for(let i=cache!.built;i<=length-2;i++)span(cache!.full,knots,end,i,tail,extra);return cache!.full;
}
