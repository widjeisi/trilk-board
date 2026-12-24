import {authorizeTestFetch,clearTestBoard} from './authorized-fetch.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {deflateSync} from 'node:zlib';
import {inspectRaster,readImageBody,MAX_IMAGE_BYTES} from '../lib/image-format.ts';
import {resizeImage,imageCorners} from '../lib/image-geometry.ts';
function crc32(bytes){let crc=0xffffffff;for(const byte of bytes){crc^=byte;for(let n=0;n<8;n++)crc=(crc>>>1)^((crc&1)?0xedb88320:0);}return (crc^0xffffffff)>>>0;}
function chunk(kind,bytes){const name=Buffer.from(kind),length=Buffer.alloc(4),crc=Buffer.alloc(4);length.writeUInt32BE(bytes.length);crc.writeUInt32BE(crc32(Buffer.concat([name,bytes])));return Buffer.concat([length,name,bytes,crc]);}
const width=480,height=280,raw=Buffer.alloc((width*4+1)*height);
for(let y=0;y<height;y++)for(let x=0;x<width;x++){const at=y*(width*4+1)+1+x*4,blue=x>35&&x<445&&y>38&&y<95,bar=x>35&&x<350&&y>130&&y<143||x>35&&x<290&&y>165&&y<178||x>35&&x<390&&y>200&&y<213;raw[at]=blue?45:bar?207:245;raw[at+1]=blue?80:bar?216:247;raw[at+2]=blue?255:bar?235:252;raw[at+3]=255;}
const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(width);ihdr.writeUInt32BE(height,4);ihdr[8]=8;ihdr[9]=6;
const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
const buffer=png.buffer.slice(png.byteOffset,png.byteOffset+png.byteLength);assert.deepEqual(inspectRaster(buffer),{mime:'image/png',width,height});
assert.throws(()=>inspectRaster(new TextEncoder().encode('<svg onload="alert(1)"></svg>').buffer));
const bomb=buffer.slice(0);new DataView(bomb).setUint32(16,1000000);assert.throws(()=>inspectRaster(bomb));
for(const b of [new ArrayBuffer(0),Uint8Array.from([255,216,255,255,255]).buffer])assert.throws(()=>inspectRaster(b));
const streamed=await readImageBody(new ReadableStream({start(c){c.enqueue(png.subarray(0,10));c.enqueue(png.subarray(10));c.close();}}));assert.deepEqual(new Uint8Array(streamed),new Uint8Array(buffer));
let cancelled=false;await assert.rejects(readImageBody(new ReadableStream({start(c){c.enqueue(new Uint8Array(MAX_IMAGE_BYTES+1));},cancel(){cancelled=true;}})));assert.equal(cancelled,true);
const item={id:'sample',kind:'image',x:100,y:200,w:480,h:280,assetId:'a'.repeat(32),color:'#2d50ff',size:1};
for(let corner=0;corner<4;corner++){const anchor=imageCorners(item)[(corner+2)%4],resized=resizeImage(item,corner,[corner===0||corner===3?-200:900,corner<2?-100:800]);assert.ok(Math.abs(resized.w/resized.h-480/280)<1e-8);assert.deepEqual(imageCorners(resized)[(corner+2)%4],anchor);assert.ok(resized.w>0&&resized.h>0);}
const tiny=resizeImage(item,0,[10000,10000]),huge=resizeImage(item,2,[1000000,1000000]);assert.ok(tiny.w>=8&&tiny.h>=8);assert.ok(huge.w<=10000&&huge.h<=10000);
const origin=process.env.TEST_ORIGIN||'http://127.0.0.1:5173';
await authorizeTestFetch(origin);
async function post(path,body){const r=await fetch(origin+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const data=await r.json();assert.ok(r.ok,JSON.stringify(data));return data;}
const {id}=await post('/api/rooms',{}),path='/api/board/'+id;await clearTestBoard(origin+path);await post(path,{op:'title',title:'Скриншоты на доске'});
const upload=await fetch(origin+path+'/assets',{method:'POST',headers:{'Content-Type':'image/png'},body:png});assert.equal(upload.status,201,await upload.clone().text());const asset=await upload.json();assert.equal(asset.width,width);assert.equal(asset.height,height);
const url=origin+path+'/assets/'+asset.id,response=await fetch(url);assert.equal(response.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await response.arrayBuffer()),png);const cached=await fetch(url,{headers:{'If-None-Match':response.headers.get('etag')}});assert.equal(cached.status,304);
const image={...item,id:'image-shared',assetId:asset.id,x:300,y:230,text:'Тестовый скриншот'};await post(path,{op:'put',item:image});
const sync=()=>post(path,{op:'sync',client:'image-verifier',protocol:2,cursor:-1});let data=await sync(),stored=data.items.find(i=>i.id===image.id);assert.equal(stored.kind,'image');assert.equal(stored.assetId,asset.id);assert.equal(stored.points,undefined);assert.equal(stored.fading,null);
await post(path,{op:'put',item:resizeImage(image,2,[900,600])});data=await sync();stored=data.items.find(i=>i.id===image.id);assert.ok(stored.w>image.w);assert.ok(Math.abs(stored.w/stored.h-image.w/image.h)<1e-8);
await post(path,{op:'delete',itemId:image.id});assert.equal((await sync()).items.find(i=>i.id===image.id).deleted,1);await post(path,{op:'put',item:image});assert.equal((await sync()).items.find(i=>i.id===image.id).deleted,0);assert.equal((await fetch(url)).status,200,'Undo keeps the source file available.');
const {id:other}=await post('/api/rooms',{});assert.equal((await fetch(origin+'/api/board/'+other+'/assets/'+asset.id)).status,404);const foreign=await fetch(origin+'/api/board/'+other,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({op:'put',item:image})});assert.equal(foreign.status,400);
const invalid=await fetch(origin+path+'/assets',{method:'POST',headers:{'Content-Type':'image/png'},body:'<svg/>'});assert.equal(invalid.status,400);
const badOrigin=await fetch(origin+path+'/assets',{method:'POST',headers:{Origin:'https://example.com'},body:png});assert.equal(badOrigin.status,403);
await fs.writeFile('tests/qa-room.json',JSON.stringify({id}));await fs.writeFile('../image-fixture.png',png);
console.log('PASS: raster validation, bounded uploads, aspect-ratio resize, persistent R2 upload/read/cache, shared image objects, delete/undo, room isolation, forged asset rejection and origin checks. QA room: '+id);
