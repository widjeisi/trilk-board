import assert from 'node:assert/strict';
import {ContactInput,bindContactInput} from '../lib/contact-input.ts';
import {appendStrokePoint,drawStroke} from '../lib/board.ts';
const pointer=(pointerId,pointerType='pen',clientX=100,clientY=150,timeStamp=100,buttons=1)=>({pointerId,pointerType,clientX,clientY,timeStamp,buttons,button:buttons?0:-1,cancelable:true,preventDefault(){}});
const touch=(identifier,timeStamp,x=100,y=150)=>({changedTouches:[{identifier,clientX:x,clientY:y,touchType:'stylus'}],timeStamp,cancelable:true,preventDefault(){}});
function harness(){
 let active=null;const saved=[],starts=[];
 const finish=(e,cancel)=>{
  if(!active||active.id!==e.pointerId)return;
  if(!cancel||active.type==='pen'){if(!cancel)appendStrokePoint(active.points,[e.clientX,e.clientY,.5],1,true);saved.push(active.points);}
  active=null;
 };
 const handlers={active:()=>active,down:e=>{assert.equal(active,null,'Old contacts must be cleared before a new pen contact.');active={id:e.pointerId,type:e.pointerType,points:[[e.clientX,e.clientY,.5]],raw:[e.clientX,e.clientY]};starts.push(e.pointerType);},move:e=>{if(active?.id===e.pointerId&&(active.raw[0]!==e.clientX||active.raw[1]!==e.clientY)){appendStrokePoint(active.points,[e.clientX,e.clientY,.5]);active.raw=[e.clientX,e.clientY];}},up:finish,retarget:(from,to)=>{if(active?.id!==from)return false;active.id=to;return true;},interrupt:()=>{if(active)finish({pointerId:active.id},true);}};
 return {input:new ContactInput(handlers),handlers,saved,starts,active:()=>active};
}
// Rapid contacts, both event orders, missing pointerdown/up and touch-only Pencil events.
for(const order of ['pointer-first','touch-first','touch-only','pointer-only']){
 const h=harness();
 for(let i=0;i<100;i++){
  const t=i*20,x=100+i,down=pointer(1,'pen',x,150,t),up=pointer(1,'pen',x,150,t+8,0),start=touch(i,t+1,x),end=touch(i,t+9,x);
  if(order==='pointer-first'){h.input.down(down);h.input.startTouches(start);h.input.end(up);h.input.endTouches(end);}
  if(order==='touch-first'){h.input.startTouches(start);h.input.down(down);h.input.endTouches(end);h.input.end(up);}
  if(order==='touch-only'){h.input.startTouches(start);h.input.endTouches(end);}
  if(order==='pointer-only'){h.input.down(down);h.input.end(up);}
 }
 assert.equal(h.saved.length,100,order+': every short contact must produce exactly one dot.');assert.equal(h.starts.length,100);assert.ok(h.saved.every(p=>p.length===1));assert.equal(h.active(),null);
}
{
 const h=harness();h.input.startTouches(touch(1,10));
 h.input.move(pointer(1,'pen',170,200,12,0));assert.ok(h.active(),'Spurious hover must not cancel an active native Pencil touch.');
 h.input.moveTouches(touch(1,13,140,160));h.input.move(pointer(1,'pen',140,160,14));h.input.end(pointer(1,'pen',0,0,15,0),true);assert.ok(h.active(),'A native touch survives cancellation of its duplicate pointer stream.');
 h.input.endTouches(touch(1,20,140,160));h.input.end(pointer(1,'pen',140,160,21,0));assert.equal(h.saved.length,1);assert.equal(h.saved[0].at(-1)[0],140);
}
{
 const h=harness();h.input.down(pointer(3,'touch'));h.input.down(pointer(7));assert.equal(h.active().type,'pen');assert.equal(h.saved.length,0,'Palm contact is discarded when a pen takes over.');
 h.input.down(pointer(4,'touch'));h.input.move(pointer(3,'touch',200,250));h.input.end(pointer(4,'touch',0,0,110,0));assert.equal(h.active().type,'pen');
 h.input.move(pointer(7,'pen',140,180));h.input.end(pointer(7,'pen',140,180,120,0));assert.equal(h.saved.length,1);
 h.input.move(pointer(3,'touch',250,250));assert.equal(h.active(),null);h.input.end(pointer(3,'touch',250,250,130,0));
 h.input.down(pointer(5,'touch'));assert.equal(h.active().type,'touch','Fresh intentional finger gestures work after lifting the pen.');
}
{
 const h=harness();h.input.move(pointer(1,'pen',100,150,100,0));assert.equal(h.active(),null,'Hover alone never draws.');
 h.input.move(pointer(1,'pen',100,150,110,1));h.input.move(pointer(1,'pen',120,170,115,1));h.input.move(pointer(1,'pen',999,999,120,0));
 assert.equal(h.saved.length,1,'Lost down/up events can recover from contact/hover transitions.');assert.ok(h.saved[0].at(-1)[0]<121,'Hover coordinates must never be added to ink.');
 h.input.down(pointer(1));h.input.move(pointer(1,'pen',120,160));h.input.down(pointer(1,'pen',200,250,200));assert.equal(h.saved.length,2,'A stale pen contact cannot block the next one.');h.input.end(pointer(1,'pen',200,250,210,0));assert.equal(h.saved.length,3);
 h.input.down(pointer(1));h.input.move(pointer(1,'pen',140,170));h.input.end(pointer(1,'pen',0,0,300,0),true);assert.equal(h.saved.length,4);assert.ok(h.saved.at(-1).at(-1)[0]>100,'Cancellation preserves captured ink without adding a bogus origin point.');
}
// Failed capture and release outside the canvas are handled by window listeners.
{
 const h=harness(),surface=new EventTarget();surface.contains=t=>t===surface;surface.setPointerCapture=()=>{throw Error('capture unavailable');};
 globalThis.window=new EventTarget();globalThis.document=new EventTarget();document.hidden=false;
 const dispose=bindContactInput(surface,h.handlers);
 const event=(type,p)=>{const e=new Event(type,{cancelable:true});for(const [key,value] of Object.entries(p))Object.defineProperty(e,key,{value,configurable:true});return e;};
 surface.dispatchEvent(event('pointerdown',pointer(1)));window.dispatchEvent(event('pointermove',pointer(1,'pen',140,180)));surface.dispatchEvent(event('lostpointercapture',pointer(1)));window.dispatchEvent(event('pointerup',pointer(1,'pen',140,180,120,0)));assert.equal(h.saved.length,1);assert.equal(h.active(),null);
 surface.dispatchEvent(event('pointerdown',pointer(2)));window.dispatchEvent(new Event('blur'));assert.equal(h.saved.length,2);assert.equal(h.active(),null);
 dispose();surface.dispatchEvent(event('pointerdown',pointer(3)));assert.equal(h.active(),null,'Unmount removes native listeners.');
 delete globalThis.window;delete globalThis.document;
}
// A zero-length stylus contact is visible at the fixed width, regardless of input pressure.
let radius=0;drawStroke({save(){},restore(){},translate(){},beginPath(){},arc(x,y,r){radius=r;},fill(){}},{id:'dot',kind:'stroke',x:0,y:0,color:'#2d50ff',size:3,pressure:false,points:[[100,150,.5]]});assert.equal(radius,1.5);
console.log('PASS: 400 rapid taps without duplicates, Pointer/Touch ordering, Pencil touch fallback, palm priority, hover exclusion, missing down/up recovery, stale contacts, cancellation, capture failure, outside release, blur, listener cleanup, fixed-width dots.');
