import {projectWorld} from "../lib/board-preview.ts";
import test from "node:test";
import assert from "node:assert/strict";
import { InkRenderer } from "../lib/ink-renderer.ts";
import { surfaces } from "../lib/appearance.ts";
import { noteInset, noteLayout, textLayout } from "../lib/note-layout.ts";
import { cleanRuns, formatting } from "../lib/text-runs.ts";
import { inspectRaster, MAX_IMAGE_BYTES, readImageBody } from "../lib/image-format.ts";
import { prepareImage } from "../lib/image-client.ts";
import { exportBoardPNG } from "../lib/export-board.ts";

function globals(t,properties) {
  const initial = Object.fromEntries(Object.keys(properties).map(k=>[k,Object.getOwnPropertyDescriptor(globalThis,k)]));
  t.after(()=>{
    for(const [k,descriptor] of Object.entries(initial)) {
      if(descriptor) Object.defineProperty(globalThis,k,descriptor);
      else delete globalThis[k];
    }
  });
  Object.assign(globalThis,properties);
}

function drawingSurface() {
  const calls=[];
  const context={};
  for(const key of ["save","restore","beginPath","clip","clearRect","setTransform","resetTransform",
    "translate","rect","stroke","scale","fillRect","fillText","moveTo","bezierCurveTo"])
    context[key]=(...args)=>calls.push([key,...args]);
  return {calls,width:0,height:0,getContext:()=>context,toBlob:callback=>callback(null)};
}
const line = (id,x,y)=>({id,kind:"stroke",color:"#2d50ff",size:4,x,y,points:[[0,0,0.5],[20,10,0.5]]});

for (const ratio of [1,1.25,2,3]) {
  test("Incremental drawing clips old and new bounds at screen density "+ratio,t=>{
    globals(t,{innerWidth:640,innerHeight:480,devicePixelRatio:ratio});
    const canvas=drawingSurface(), renderer=new InkRenderer(), dpr=Math.min(2,ratio);
    const a=line("a",10,20), b=line("b",420,220), outside=line("c",-900,500);
    const view={x:0,y:0,z:1};
    const render = (items,hidden=()=>false,surface=surfaces[0])=>{
      canvas.calls.length=0;
      renderer.render(canvas,view,items,hidden,surface);
      return canvas.calls.filter(([fn])=>fn==="clearRect" || fn==="translate");
    };
    assert.deepEqual(render([a,b,outside]),[["clearRect",0,0,640*dpr,480*dpr],["translate",10,20],["translate",420,220]]);
    assert.deepEqual(render([a,b,outside]),[]);
    assert.deepEqual(render([a,b]),[]);
    const moved={...a,x:60,y:90};
    const left=Math.floor(5*dpr),top=Math.floor(15*dpr);
    assert.deepEqual(render([moved,b]),[
      ["clearRect",left,top,Math.ceil(85*dpr)-left,Math.ceil(105*dpr)-top],["translate",60,90],
    ]);
    assert.equal(render([moved,b],id=>id==="a").length,1);
    assert.equal(render([moved,b]).length,2);
    view.z=2;
    assert.equal(render([moved,b]).length,2);
    assert.deepEqual(render([moved,b],()=>false,surfaces.find(s=>s.dark))[0],
      ["clearRect",0,0,640*dpr,480*dpr]);
    globalThis.innerWidth=700;
    assert.equal(render([])[0][3],700*dpr);
  });
}

test("The dirty rectangle repaints overlapping marker ink and skips distant strokes",t=>{
  globals(t,{innerWidth:500,innerHeight:500,devicePixelRatio:1});
  const canvas=drawingSurface(),renderer=new InkRenderer(),view={x:0,y:0,z:1};
  const a=line("a",40,45),marker={...line("b",48,50),brush:"highlighter"},b=line("c",480,495);
  renderer.render(canvas,view,[a,marker,b],()=>false);
  canvas.calls.length=0;
  renderer.render(canvas,view,[marker,b],()=>false);
  assert.deepEqual(canvas.calls.filter(([fn])=>fn==="translate"),[["translate",48,50]]);
  assert.ok(canvas.calls.findIndex(c=>c[0]==="clip")<canvas.calls.findIndex(c=>c[0]==="clearRect"));
  assert.equal(canvas.calls.at(-1)[0],"restore");
});

test("Narrow notes keep graphemes, blank rows, CRLF, title and measured height",t=>{
  const segmenter=new Intl.Segmenter("ru",{granularity:"grapheme"});
  const ctx={measureText:text=>({width:[...segmenter.segment(text)].length*10})};
  globals(t,{document:{createElement:()=>({getContext:()=>ctx})}});
  const text="01\r\nИмя\n\n👩🏿‍🔬е́🇷🇺👨‍👩‍👧‍👦月\nА БВ Г\nЯ\tЯ";
  const item=Object.freeze({kind:"note",text,size:15,w:noteInset*2+30,h:10});
  const layout=noteLayout(item);
  assert.deepEqual(layout.rows.map(r=>r.text),["01","Имя","","👩🏿‍🔬е́🇷🇺","👨‍👩‍👧‍👦月","А","БВ","Г","Я","Я"]);
  assert.deepEqual(layout.rows.slice(0,3).map(r=>r.role),["number","title","body"]);
  assert.equal(noteLayout(item),layout);
  assert.equal(layout.height,Math.ceil(layout.rows.at(-1).top+layout.rows.at(-1).lineHeight+18));
  assert.equal(noteLayout({...item,w:300}).rows.at(-1).text,"Я    Я");
  assert.equal(noteLayout({...item,text:"🙂".repeat(3000)}).rows.length,1000);
});

function pngHeader(w,h) {
  const bytes=Uint8Array.from([137,80,78,71,13,10,26,10,0,0,0,13,73,72,68,82,0,0,0,0,0,0,0,0]);
  const view=new DataView(bytes.buffer);
  view.setUint32(16,w);
  view.setUint32(20,h);
  return bytes.buffer;
}
for(const [width,height,ok] of [[12000,1,true],[1,12001,false],[8000,5000,true],[8000,5001,false],[0,1,false]]) {
  test("PNG dimensions "+width+"x"+height,()=>{
    const bytes=pngHeader(width,height);
    if(ok) assert.deepEqual(inspectRaster(bytes),{width,height,mime:"image/png"});
    else assert.throws(()=>inspectRaster(bytes));
    for(let n=0;n<bytes.byteLength;n++) assert.throws(()=>inspectRaster(bytes.slice(0,n)));
  });
}

for(const marker of [192,194,195,201,207]) {
  test("JPEG dimensions after application metadata, SOF "+marker,()=>{
    const bytes=Uint8Array.from([255,216,255,225,0,4,5,6,255,255,marker,0,11,8,0,49,1,1,1,1,17,0]);
    assert.deepEqual(inspectRaster(bytes.buffer),{mime:"image/jpeg",width:257,height:49});
    for(let n=0;n<bytes.length;n++) assert.throws(()=>inspectRaster(bytes.slice(0,n).buffer));
    bytes[5]=1;
    assert.throws(()=>inspectRaster(bytes.buffer));
  });
}

for(const kind of ["VP8 ","VP8X","VP8L"]) {
  test("WebP dimensions "+kind,()=>{
    const bytes=new Uint8Array(30);
    bytes.set(new TextEncoder().encode("RIFF....WEBP"+kind));
    if(kind==="VP8 ") bytes.set([157,1,42,1,193,49,128],23);
    if(kind==="VP8X") bytes.set([0,1,0,48,0,0],24);
    if(kind==="VP8L") {
      bytes[20]=47;
      new DataView(bytes.buffer).setUint32(21,256+(48<<14),true);
    }
    assert.deepEqual(inspectRaster(bytes.buffer),{mime:"image/webp",width:257,height:49});
    assert.throws(()=>inspectRaster(bytes.slice(0,kind==="VP8L"?24:29).buffer));
  });
}

test("Chunked image at quota succeeds and the next byte cancels the stream",async()=>{
  for(const overflow of [false,true]) {
    let cancelled=false;
    const stream=new ReadableStream({
      start(c){
        c.enqueue(new Uint8Array(MAX_IMAGE_BYTES-1));
        c.enqueue(Uint8Array.of(123));
        if(overflow) c.enqueue(Uint8Array.of(1));
        else c.close();
      },
      cancel(){cancelled=true;},
    });
    if(overflow) await assert.rejects(readImageBody(stream),/8 МБ/);
    else assert.equal(new Uint8Array(await readImageBody(stream)).at(-1),123);
    assert.equal(cancelled,overflow);
    assert.equal(stream.locked,false);
  }
  await assert.rejects(readImageBody(null),/Пустое/);
});

test("Reject huge files before allocation, and oversized resolution before decoding",async()=>{
  await assert.rejects(prepareImage({size:32*1024*1024+1,arrayBuffer:assert.fail}),/32 МБ/);
  await assert.rejects(prepareImage(new File([pngHeader(8001,8000)],"x.png")),/разрешение/);
});

test("PNG export skips fading objects, caps the longer side and reports encoder failure",async t=>{
  const canvas=drawingSurface(), notices=[];
  globals(t,{document:{createElement:()=>canvas}});
  const source=new Map([["a",{...line("a",150,150),fading:1}]]);
  const exportNow=()=>exportBoardPNG(source,"fixture","Тест",s=>notices.push(s));
  await exportNow();
  assert.match(notices.pop(),/ничего нет/);
  source.set("b",line("b",-2000,0));
  source.set("c",line("c",9000,0));
  await exportNow();
  assert.equal(canvas.width,4096);
  assert.ok(canvas.height>0);
  assert.equal(canvas.calls.filter(c=>c[0]==="stroke").length,2);
  assert.match(notices.pop(),/Не удалось создать PNG/);
});

test("PNG uses italic fonts and underlines only the visible rows at their alignment",async t=>{
  const canvas=drawingSurface(), ctx=canvas.getContext(), fonts=[];
  ctx.measureText=text=>({width:text.length*10,alphabeticBaseline:-18});
  ctx.fillText=text=>{ if(text) fonts.push(ctx.font); };
  globals(t,{document:{createElement:()=>canvas}});
  const style={size:20,w:200,x:10,y:40,color:"#15223e",italic:true,underline:true};
  const source=new Map([
    ["a",{...style,id:"a",kind:"text",text:"AB\n\nC",align:"center",bold:true}],
    ["b",{...style,id:"b",kind:"note",text:"ABC",align:"right",y:200}],
  ]);
  await exportBoardPNG(source,"fixture","Test",()=>{});
  assert.match(fonts[0],/^italic 750 20px /);
  assert.equal(fonts[0],fonts[1]);
  assert.match(fonts[2],/^italic 400 20px /);
  const lines=canvas.calls.filter(([fn,,,,h])=>fn==="fillRect" && h===1.2);
  assert.deepEqual(lines.map(([,x,,w])=>[x,w]),[[100,20],[105,10],[180-noteInset,30]]);
  assert.ok(lines[1][2]-lines[0][2]>50);
});

test("Formatting stays with the source text across soft breaks, blank lines, tabs and emoji", t=>{
  const surface=drawingSurface();
  surface.getContext().measureText=text=>({width:Array.from(text).length*10});
  globals(t,{document:{createElement:()=>surface}});
  const text="one one\n\n😊\tX";
  const runs=cleanRuns(text,[[4,0],[7,3],[9,0],[11,4],[12,0],[13,2]]);
  const item={kind:"text",text,size:16,w:50,align:"left",runs};
  const lines=textLayout(item).lines;
  assert.deepEqual(lines.map(l=>l.text),["one","one","","😊","X"]);
  assert.deepEqual(lines.map(l=>l.parts.map(p=>p.flags)),[[0],[3],[],[4],[2]]);
  const note=noteLayout({...item,kind:"note",w:100+noteInset*2});
  assert.deepEqual(note.rows.at(-1).parts.map(p=>p.text),["😊","    ","X"]);
  const uniform=formatting(cleanRuns("ab",[[1,3],[2,3]]));
  assert.ok(uniform.bold && uniform.italic && !uniform.runs);
});

test("PNG aligns mixed styles as one line and underlines only the chosen word",async t=>{
  const canvas=drawingSurface(), ctx=canvas.getContext(), labels=[];
  ctx.measureText=text=>({width:text.length*10,alphabeticBaseline:-18});
  ctx.fillText=(s,x)=>labels.push([s,x,ctx.font.split(" 20px")[0]]);
  globals(t,{document:{createElement:()=>canvas}});
  const item={id:"a",kind:"text",size:20,w:200,x:10,y:40,color:"#15223e",align:"center",
    text:"A BC D",runs:[[2,0],[4,7],[6,0]]};
  await exportBoardPNG(new Map([["a",item]]),"fixture","Test",()=>{});
  assert.deepEqual(labels,[["A ",80,"400"],["BC",100,"italic 750"],[" D",120,"400"]]);
  const underlines=canvas.calls.filter(([fn,,,,h])=>fn==="fillRect" && h===1.2);
  assert.deepEqual(underlines.map(([,x,,w])=>[x,w]),[[100,20]]);
});

test("ink-only projections preserve the geometry layer, including stacking order",()=>{
  const a={id:"a",kind:"geometry"},b={id:"b",kind:"text"},ink={id:"ink",kind:"stroke"};
  const map=(...items)=>new Map(items.map(item=>[item.id,item]));
  const world=projectWorld(map(a,ink,b));
  assert.deepEqual([...world.values()],[a,b]);
  assert.equal(projectWorld(map(a,b,{...ink}),world),world);
  assert.notEqual(projectWorld(map(b,a),world),world);
  assert.notEqual(projectWorld(map({...a},b),world),world);
  assert.notEqual(projectWorld(map(a),world),world);
});
