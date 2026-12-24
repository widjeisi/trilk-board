import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {bufferUnits,planBuffer,inkCreated} from '../lib/ink-buffer.ts';
import {readFileSync,readdirSync} from 'node:fs';
import {oldestToRemove,bufferedItems} from '../lib/board.ts';
import {makeGeometry,resolveGeometry,cleanGeometry} from '../lib/geometry.ts';
import {eraserHits} from '../lib/eraser.ts';
import {recognizeShape,ShapeRecognitionQueue} from '../lib/shape-recognition.ts';
import {encodeStroke,decodeStroke} from '../lib/stroke-codec.ts';
const sqlite=new DatabaseSync(':memory:');
const migrations=new URL('../drizzle/',import.meta.url);
for(const name of readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort()){
  if(name.startsWith('0007_')){
    sqlite.exec(`INSERT INTO rooms(id,title,created,revision,generation) VALUES('default','Test',0,7,2);
      INSERT INTO rooms(id,title,created,ink_limit,revision) VALUES('custom','Test',1,12000,3);
      INSERT INTO items(room,id,kind,payload,points,created,fading,version)
        VALUES('custom','fading','stroke','{"old":1}',30,1,100,3);`);
  }
  sqlite.exec(readFileSync(new URL(name,migrations),'utf8'));
}
assert.equal(sqlite.prepare("SELECT name FROM sqlite_master WHERE name='recognition_quota'").get(), undefined);
const room=id=>sqlite.prepare('SELECT * FROM rooms WHERE id=?').get(id);
assert.equal(room('default').ink_limit,40000);
assert.equal(room('default').generation,2);
assert.equal(room('custom').ink_limit,12000);
const migrated=sqlite.prepare("SELECT * FROM items WHERE room='custom'").get();
assert.equal(migrated.deleted,1);
assert.equal(migrated.version,room('custom').revision);
assert.equal(migrated.version,4);
const entry=(id,points,created,extra={})=>({id,points,created,...extra});
const outOfOrder=[entry('newest',4,3000),entry('oldest',4,1000),entry('middle',4,2000)];
assert.deepEqual(oldestToRemove(outOfOrder,10),['oldest']);
assert.deepEqual(oldestToRemove([...outOfOrder,entry('huge',25,5000)],10),['oldest','middle','newest']);
assert.deepEqual(oldestToRemove([entry('z-first',6,6000),entry('a-second',6,6000)],10),['z-first']);
assert.equal(bufferUnits({kind:'note',text:'А😊Б'}),3);
assert.equal(bufferUnits({kind:'text',text:''}),1);
for (const kind of ['image','geometry','rect','ellipse','fill','arrow'])
  assert.equal(bufferUnits({kind}),50);
const batch=[entry('first',1000,1),entry('second',2000,2),entry('last',2000,3)];
assert.deepEqual(planBuffer(batch,2000,false,2),{hide:['first','second'],restore:[],purge:[]});
const reserve=batch.map((item,n)=>n<2?{...item,reservedAt:2}:item);
assert.deepEqual(planBuffer(reserve,5000,false,3).restore,[]);
assert.deepEqual(planBuffer(reserve,4000,true,3).restore,['second']);
assert.deepEqual(planBuffer(reserve,5000,true,3).restore,['second','first']);
assert.deepEqual(planBuffer([...reserve,entry('next',2000,4)],2000,false,3).purge,['second','first']);
assert.deepEqual(planBuffer([entry('large',3001,1),entry('last',1,2)],2000,false,2).purge,['large']);
const linked=[entry('base',50,1),entry('other',50,2),entry('child',50,3,{parents:['base']}),entry('end',1950,4)];
assert.deepEqual(planBuffer(linked,2000,false,1).hide,['base','child']);
const hidden=linked.map(e=>['base','child'].includes(e.id)?{...e,reservedAt:1}:e);
assert.deepEqual(planBuffer(hidden,2100,true,2).restore.sort(),['base','child']);
assert.deepEqual(planBuffer(hidden.filter(e=>e.id!=='base'),2100,true,2).purge,['child']);
const previewInk=(id,created)=>({id,kind:'stroke',points:Array(6),created});
const first=previewInk('z-first',6000),second=previewInk('a-second',6000);
const local=new Map([[first.id,first],['note',{id:'note',kind:'note'}]]);
const preview=bufferedItems(local,10,[second]);
assert.deepEqual([...preview.visible.keys()],['note']);
assert.deepEqual([...preview.hidden],['z-first']);
assert.ok(local.has('z-first'),'Preview can roll back on a rejected save');
assert.equal(bufferedItems(local,10,[first]).hidden.size,0,'Count duplicate WebRTC data only once');
const stroke={id:'born',kind:'stroke',x:0,y:0,color:'#2d50ff',size:3,created:Date.now(),points:[[0,0,.5],[100,0,.5]]};assert.equal(decodeStroke(encodeStroke(stroke)).created,stroke.created);assert.equal(inkCreated(NaN,10000),10000);
const near=(a,b)=>assert.ok(Math.abs(a-b)<1e-6);
for(const type of ['trapezoid','trapezoid-isosceles','trapezoid-right'])for(const end of [[200,120],[-200,120],[200,-120],[-200,-120]]){const item=makeGeometry(type,[10,20],end);item.geometry=cleanGeometry(item.geometry);const g=resolveGeometry(item,new Map()),p=g.vertices;assert.ok(p[0][1]>p[2][1],`${type} has its long base below`);assert.ok(Math.abs(p[1][0]-p[0][0])>Math.abs(p[2][0]-p[3][0]));near(p[0][1],p[1][1]);near(p[2][1],p[3][1]);}
const circle=makeGeometry('circle',[100,100],[160,100]),rectangle=makeGeometry('rectangle',[200,100],[300,200]),line=makeGeometry('line',[0,250],[100,250]),triangle=makeGeometry('triangle',[400,100],[500,200]);const all=new Map([circle,rectangle,line,triangle].map(i=>[i.id,i]));
assert.deepEqual(eraserHits(new Map([[circle.id,circle]]),[100,100],[100,100],5),[],'Empty circle interior is safe');assert.ok(eraserHits(all,[155,0],[155,220],3).includes(circle.id),'Fast sweep crosses the boundary');assert.ok(eraserHits(all,[190,150],[310,150],3).includes(rectangle.id));assert.ok(eraserHits(all,[800,240],[800,260],2).includes(line.id),'Infinite line outside its handles');assert.ok(eraserHits(all,[400,150],[510,150],4).includes(triangle.id));
const ellipse=makeGeometry('ellipse',[10,10],[160,70]);assert.ok(eraserHits(new Map([[ellipse.id,ellipse]]),[0,40],[180,40],3).includes(ellipse.id));
const arrow={id:'arrow',kind:'arrow',x:0,y:0,w:100,h:100,size:3,color:'#2d50ff'};assert.deepEqual(eraserHits(new Map([[arrow.id,arrow]]),[0,100],[100,0],3),['arrow']);assert.deepEqual(eraserHits(new Map([['image',{...arrow,id:'image',kind:'image'}],['note',{...arrow,id:'note',kind:'note'}]]),[0,100],[100,0],3),[]);
const ink=(points)=>({...stroke,id:crypto.randomUUID(),points:points.map(p=>[...p,.5])});
for(const zoom of [.25,1,2])for(const angle of [0,.6,1.57]){const p=Array.from({length:120},(_,i)=>{const x=i*2/zoom,y=(Math.sin(i*.3)*2.8+Math.sin(i*.08)*3)/zoom;return[x*Math.cos(angle)-y*Math.sin(angle),x*Math.sin(angle)+y*Math.cos(angle)];});const i=ink(p),result=recognizeShape([i],zoom);assert.equal(result?.geometry.type,'segment');assert.deepEqual(result.geometry.handles[0],[p[0][0],p[0][1]]);}
const converted=[],q=new ShapeRecognitionQueue((s,g)=>converted.push(g));q.configure(true);q.add(ink([[0,0],[80,3],[160,0]]));q.flush();assert.equal(converted.length,1,'Long line straightens after a pause');q.add(ink([[0,0],[12,1],[24,0]]));q.flush();assert.equal(converted.length,1,'Short marks stay as drawn');q.cancel();
console.log('PASS: FIFO under reordered arrival, immediate hiding and bounded reserve restoration, oversized newest stroke, immutable binary birth, upright trapezoids in every drag direction, swept geometry eraser, wobbly straight lines across zoom/rotation.');
