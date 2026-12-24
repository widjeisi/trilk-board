import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { draw, waitForQueue } from "./reconnect-browser.mjs";

const ready = p => p.getByText("Всё сохранено",{exact:true}).waitFor();

async function seedDrafts(p) {
  // Alter a copy of a real offline write in this browser's temporary IndexedDB.
  await p.evaluate(()=>new Promise((resolve,reject)=>{
    const open = indexedDB.open("trilk-board-outbox");
    open.onerror = ()=>reject(open.error);
    open.onsuccess = ()=>{
      const db = open.result;
      const tx = db.transaction("writes","readwrite");
      const store = tx.objectStore("writes");
      const get = store.getAll();
      get.onsuccess = ()=>{
        const sample = get.result[0];
        const time = Date.now();
        function add(key, values = {}, command = {}, scope = sample.scope) {
          store.put({...sample, ...values, scope, id:scope+":"+key,
            body:{...sample.body,...command,operationId:key}});
        }
        add("too-old",{created:time-43200001});
        add("future",{created:time+3600000});
        add("failed",{failure:"Уже отклонено"});
        add("other-generation",{}, {generation:sample.body.generation+1});
        add("old-title",{packed:undefined},{op:"title",title:"Устаревшее название"});
        add("old-limit",{packed:undefined},{op:"settings",limit:2000});
        add("broken",{packed:sample.packed.slice(0,11)});
        add("unrelated",{},{},"another-room:scope");
      };
      tx.oncomplete = ()=>{db.close();resolve();};
      tx.onabort = ()=>reject(tx.error);
    };
  }));
}

export async function check([a,b],db,room,renewSession) {
  const path = "**/api/board/"+room+"/stroke";
  const offline = r=>r.abort("internetdisconnected");
  await Promise.all([ready(a),ready(b)]);
  const state = () => db.prepare("SELECT revision,title,ink_limit FROM rooms WHERE id=?").get(room);
  const initial = state();
  await a.route(path,offline);
  const prompts = [];
  let acceptRecovery = false;
  a.on("dialog", d=>{
    if (d.type()!=="confirm") return d.accept();
    prompts.push(d.message());
    return acceptRecovery ? d.accept() : d.dismiss();
  });
  for (let i=0;i<6;i++) await draw(a,195+45*i);
  await waitForQueue(a,6);
  assert.deepEqual(state(),initial);
  await seedDrafts(a);
  await waitForQueue(a,14);
  // Two tabs see the same pending operations. Neither can post a broken packet.
  const sent = [];
  for (const p of [a,b]) p.on("request", r=>{
    if(r.url().endsWith("/stroke")) sent.push(JSON.parse(r.headers()["x-board-command"]).operationId);
  });
  await a.reload();
  await a.unroute(path,offline);
  await b.reload();
  await waitForQueue(a,8);
  assert.equal(new Set(sent).size,6);
  assert.equal(state().revision,initial.revision+6);
  assert.deepEqual({...state(),revision:initial.revision},{...initial});
  const saved = db.prepare("SELECT payload FROM items WHERE room=? AND deleted=0").all(room)
    .map(row=>JSON.parse(row.payload));
  assert.equal(saved.length,6);
  assert.equal(new Set(saved.map(i=>i.y)).size,6);
  // A tab that loads after the first writes can auto-fit the board on connect.
  // Check both ends of every restored stroke on the permanent canvas in each tab.
  const endpoints = saved.flatMap(({x,y,points}) =>
    [points[0],points.at(-1)].map(([dx,dy]) => [x+dx,y+dy]));
  for (const p of [a,b]) {
    await p.waitForFunction(points => {
      const layer = document.querySelector(".world-layer");
      const canvas = document.querySelector(".ink-canvas:not(.live-canvas)");
      if (!layer || !canvas?.clientWidth || !canvas.clientHeight) return false;
      const view = new DOMMatrixReadOnly(getComputedStyle(layer).transform);
      const ctx = canvas.getContext("2d");
      return points.every(([x,y]) => {
        const point = view.transformPoint({x,y});
        const px = Math.floor(point.x * canvas.width / canvas.clientWidth);
        const py = Math.floor(point.y * canvas.height / canvas.clientHeight);
        const pixels = ctx.getImageData(px-1,py-1,3,3).data;
        return pixels.some((value,i) => i%4 === 3 && value > 0);
      });
    }, endpoints, {polling:100});
  }
  const button = a.getByRole("button",{name:/Скачать черновики \(7\)/}).first();
  await button.waitFor();
  const [file] = await Promise.all([a.waitForEvent("download"),button.click()]);
  assert.equal(file.suggestedFilename(), "trilk-drafts-" + room + ".json");
  const data = JSON.parse(await readFile(await file.path(),"utf8"));
  assert.equal(data.roomId,room);
  const drafts = new Map(data.operations.map(row=>[row.command.operationId,row]));
  assert.deepEqual([...drafts.keys()].sort(),
    ["broken","failed","future","old-limit","old-title","other-generation","too-old"]);
  assert.equal(drafts.get("failed").failure,"Уже отклонено");
  assert.equal(drafts.get("too-old").command.item.kind,"stroke");
  assert.equal(drafts.get("broken").packedBytes.length,11);
  assert.ok(drafts.get("broken").failure);
  await waitForQueue(a,8);
  console.log("PASS concurrent recovery in two tabs, isolated scopes, invalid/expired drafts and JSON backup");

  // Re-authenticate while the tab still holds the old recovery ticket.
  // Refusal must keep the drafts available for a later explicit recovery.
  const ticket = () => a.evaluate(id=>sessionStorage.getItem("trilk-recovery:"+id),room);
  const previous = await ticket();
  assert.ok(previous);
  await renewSession();
  await a.reload();
  await ready(a);
  assert.equal(prompts.length,2);
  assert.match(prompts[0],/Восстановить/);
  assert.match(prompts[1],/Скачать/);
  assert.equal(await ticket(),previous);
  await waitForQueue(a,8);
  acceptRecovery=true;
  await a.reload();
  await button.waitFor();
  assert.equal(prompts.length,3);
  assert.notEqual(await ticket(),previous);
  await waitForQueue(a,8);
  assert.equal(state().revision,initial.revision+6);
  await a.reload();
  await button.waitFor();
  assert.equal(prompts.length,3);
  assert.equal(new Set(sent).size,6);
  console.log("PASS deferred draft recovery after sign-in, explicit adoption and another reload");
}
