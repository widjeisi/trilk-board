export type BoardPointer={pointerId:number;pointerType:string;clientX:number;clientY:number;button:number;buttons:number;timeStamp:number;cancelable:boolean;preventDefault:()=>void;getCoalescedEvents?:()=>{clientX:number;clientY:number}[]};
type StylusTouch={identifier:number;clientX:number;clientY:number;touchType?:string};
type TouchInput={changedTouches:ArrayLike<StylusTouch>;timeStamp:number;cancelable:boolean;preventDefault:()=>void};
export type ContactHandlers={
 down:(e:BoardPointer)=>void;move:(e:BoardPointer)=>void;up:(e:BoardPointer,cancel:boolean)=>void;
 active:()=>{id:number;type:string}|null;retarget:(from:number,to:number)=>boolean;interrupt:()=>void;
};
// Pointer Events reserve button 5 / bit 32 for the inverted end of a pen.
// Restrict this to pens so mouse navigation buttons can never erase objects.
export function isPenEraser(e: Pick<BoardPointer, "pointerType" | "button" | "buttons">) {
  return e.pointerType === "pen" && (e.button === 5 || (e.buttons & 32) !== 0);
}
function penContact(e: BoardPointer) {
  return (e.buttons & (1 | 32)) !== 0;
}
/** Merge Pointer/Touch events into one contact; neither pressure nor hover starts ink. */
export class ContactInput{
 private touch:{id:number;virtual:number;native:number|null;x:number;y:number;at:number}|null=null;
 private pending:BoardPointer|null=null;private sequence=0;private fingers=new Set<number>();private ignored=new Set<number>();
 private handlers:ContactHandlers;
 constructor(handlers:ContactHandlers){this.handlers=handlers;}
 private same(e:{clientX:number;clientY:number;timeStamp:number},x:number,y:number,at:number){return Math.abs(e.timeStamp-at)<32&&Math.hypot(e.clientX-x,e.clientY-y)<4;}
 private alias(e:BoardPointer,id:number):BoardPointer{return {...e,pointerId:id};}
 private emitDown(e:BoardPointer){
  const active=this.handlers.active();
  if(e.pointerType==='pen'){
   for(const id of this.fingers)this.ignored.add(id);this.fingers.clear();this.handlers.interrupt();
  }else if(active?.type==='pen'||this.ignored.has(e.pointerId)){
   if(e.pointerType==='touch')this.ignored.add(e.pointerId);return;
  }
  if(e.pointerType==='touch')this.fingers.add(e.pointerId);this.handlers.down(e);
 }
 down(e:BoardPointer){
  if(e.pointerType==='pen'){
   if(!penContact(e))return;
   if(this.touch&&this.same(e,this.touch.x,this.touch.y,this.touch.at)){this.touch.native=e.pointerId;return;}
   this.touch=null;this.pending=e;
  }
  this.emitDown(e);
 }
 move(e:BoardPointer){
  if(e.pointerType==='touch'&&(this.ignored.has(e.pointerId)||this.handlers.active()?.type==='pen'))return;
  if(e.pointerType==='pen'){
   if(this.touch){if(!penContact(e))return;this.touch.native??=e.pointerId;e=this.alias(e,this.touch.virtual);}
   const active=this.handlers.active();
   if(!penContact(e)){if(active?.type==='pen'&&active.id===e.pointerId){this.handlers.interrupt();this.touch=null;this.pending=null;}return;}
   if(!active||active.id!==e.pointerId){
    // An eraser drag that started outside the board must not remove anything.
    if(isPenEraser(e))return;
    this.emitDown(e);
   }
  }
  this.handlers.move(e);
 }
 end(e:BoardPointer,cancel=false){
  this.fingers.delete(e.pointerId);if(this.ignored.delete(e.pointerId))return;
  if(e.pointerType==='pen'){
   if(this.touch){if(cancel||e.timeStamp<this.touch.at||this.touch.native!==null&&this.touch.native!==e.pointerId)return;e=this.alias(e,this.touch.virtual);this.touch=null;}
   this.pending=null;
  }
  this.handlers.up(e,cancel);
 }
 private fromTouch(t:StylusTouch,event:TouchInput,id:number,ended=false):BoardPointer{return {pointerId:id,pointerType:'pen',clientX:t.clientX,clientY:t.clientY,button:0,buttons:ended?0:1,timeStamp:event.timeStamp,cancelable:event.cancelable,preventDefault:()=>event.preventDefault()};}
 startTouches(event:TouchInput){
  for(const t of Array.from(event.changedTouches)){
   if(t.touchType!=='stylus')continue;if(event.cancelable)event.preventDefault();
   const virtual=--this.sequence,p=this.fromTouch(t,event,virtual),old=this.pending;
   const adopted=old&&this.same(p,old.clientX,old.clientY,old.timeStamp)&&this.handlers.retarget(old.pointerId,virtual);
   this.touch={id:t.identifier,virtual,native:adopted?old.pointerId:null,x:t.clientX,y:t.clientY,at:event.timeStamp};this.pending=null;
   if(!adopted)this.emitDown(p);
  }
 }
 moveTouches(event:TouchInput){
  for(const t of Array.from(event.changedTouches))if(this.touch?.id===t.identifier){if(event.cancelable)event.preventDefault();this.handlers.move(this.fromTouch(t,event,this.touch.virtual));}
 }
 endTouches(event:TouchInput,cancel=false){
  for(const t of Array.from(event.changedTouches))if(this.touch?.id===t.identifier){if(event.cancelable)event.preventDefault();const id=this.touch.virtual;this.touch=null;this.pending=null;this.handlers.up(this.fromTouch(t,event,id,true),cancel);}
 }
 reset(){this.touch=null;this.pending=null;this.fingers.clear();this.ignored.clear();this.handlers.interrupt();}
}
const snapshot=(e:PointerEvent):BoardPointer=>({pointerId:e.pointerId,pointerType:e.pointerType,clientX:e.clientX,clientY:e.clientY,button:e.button,buttons:e.buttons,timeStamp:e.timeStamp,cancelable:e.cancelable,preventDefault:()=>e.preventDefault(),getCoalescedEvents:()=>e.getCoalescedEvents?.()||[]});
export function bindContactInput(surface:HTMLElement,handlers:ContactHandlers){
 const input=new ContactInput(handlers),removers:(()=>void)[]=[];
 const listen=<K extends keyof GlobalEventHandlersEventMap|'pagehide'|'visibilitychange'>(target:EventTarget,type:K,handler:(e:K extends keyof GlobalEventHandlersEventMap?GlobalEventHandlersEventMap[K]:Event)=>void,capture=false)=>{
  const listener=handler as EventListener
  target.addEventListener(type,listener,{passive:false,capture})
  removers.push(()=>target.removeEventListener(type,listener,capture))
 };
 listen(surface,'pointerdown',e=>{input.down(snapshot(e));try{surface.setPointerCapture(e.pointerId);}catch{/* Window listeners cover unavailable/expired capture. */}});
 listen(surface,'pointermove',e=>input.move(snapshot(e)));
 listen(window,'pointermove',e=>{if(handlers.active()&&!surface.contains(e.target as Node))input.move(snapshot(e));});
 listen(window,'pointerup',e=>input.end(snapshot(e)),true);
 listen(window,'pointercancel',e=>input.end(snapshot(e),true),true);
 listen(surface,'lostpointercapture',e=>{const active=handlers.active();if(active&&(active.id===e.pointerId||active.type==='pen'&&e.pointerType==='pen'))try{surface.setPointerCapture(e.pointerId);}catch{}});
 listen(surface,'touchstart',e=>input.startTouches(e));listen(surface,'touchmove',e=>input.moveTouches(e));
 listen(window,'touchend',e=>input.endTouches(e),true);listen(window,'touchcancel',e=>input.endTouches(e,true),true);
 listen(window,'blur',()=>input.reset());listen(window,'pagehide',()=>input.reset());
 listen(document,'visibilitychange',()=>{if(document.hidden)input.reset();});
 return()=>{for(const remove of removers)remove();input.reset();};
}
