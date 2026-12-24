import assert from "node:assert/strict";
import { checkPanelScroll } from "./panels-browser.mjs";

export function seedLargeBoard(db,room) {
  const insert = db.prepare("INSERT INTO items(room,id,kind,payload,points,created,version) VALUES(?,?,?,?,?,?,1)");
  for (let i=0;i<780;i++) {
    const rect = i<720;
    const item = {id:"seed-"+i,kind:rect?"rect":"stroke",color:"#2d50ff",size:2,
      x:110+(i%36)*30, y:110+Math.floor(i/36)*26,
      ...(rect ? {w:17,h:14} : {points:Array.from({length:600},(_,n)=>[n/5,Math.sin(n/20)*6,0.5])})};
    insert.run(room,item.id,item.kind,JSON.stringify(item),rect?50:600,i+1);
  }
  db.prepare("UPDATE rooms SET revision=1,ink_limit=100000 WHERE id=?").run(room);
}
const count = (p,n) => p.waitForFunction(expected=>
  document.querySelectorAll(".board-shape.rectangle").length===expected,n);
const ready = p=>p.getByText("Всё сохранено",{exact:true}).waitFor();

export async function check([reader,writer],db,room) {
  const initial = db.prepare("SELECT id,payload FROM items WHERE room=? ORDER BY id").all(room);
  await Promise.all([reader,writer].map(p=>count(p,720)));
  await reader.keyboard.press("g");
  const tab = name => reader.getByRole("tab",{name}).click();
  await tab("Построения");
  const draw = async () => {
    for (let i=0;i<8;i++) {
      await writer.keyboard.press("r");
      await writer.waitForSelector(".tool-rect");
      const y = 155+60*i;
      await writer.mouse.move(515,y);
      await writer.mouse.down();
      await writer.mouse.move(643,y+39,{steps:5});
      await writer.mouse.up();
    }
    await ready(writer);
  };
  await Promise.all([draw(),checkPanelScroll(reader)]);
  await count(reader,728);
  const panel = reader.locator(".geometry-body");
  const first = panel.locator(".geo-tile").first();
  const last = panel.locator(".geo-tile").last();
  await last.focus();
  await reader.waitForFunction(()=>document.querySelector(".geometry-body").scrollTop>0);
  await tab("Фигуры");
  await tab("Построения");
  await first.focus();
  await reader.keyboard.press("Enter");
  assert.equal(await first.getAttribute("aria-pressed"),"true");
  await reader.getByRole("button",{name:"Свернуть геометрию"}).click();
  await writer.getByRole("button",{name:"Отменить",exact:true}).click();
  await count(reader,727);
  await writer.getByRole("button",{name:"Повторить",exact:true}).click();
  await count(reader,728);
  await reader.reload();
  await count(reader,728);
  const original = db.prepare("SELECT id,payload FROM items WHERE room=? AND id LIKE 'seed-%' AND deleted=0 ORDER BY id");
  assert.deepEqual(original.all(room),initial);
  assert.equal(db.prepare("SELECT count(*) AS n FROM items WHERE room=? AND deleted=0").get(room).n,788);
  console.log("PASS 780 objects including 36000 stroke points, remote writes while scrolling, keyboard, history and reload");
}
