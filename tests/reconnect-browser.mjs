import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const saved = p => p.getByText("Всё сохранено", { exact: true }).waitFor();
const button = (page, name) => page.getByRole("button", {name, exact:true});
const queueSize = (page, text) => page.evaluate(expected => new Promise((resolve, reject) => {
  const open = indexedDB.open("trilk-board-outbox");
  open.onerror = () => reject(open.error);
  open.onsuccess = () => {
    const db = open.result;
    if (!db.objectStoreNames.contains("writes")) {
      db.close();
      return resolve(null);
    }
    const store = db.transaction("writes").objectStore("writes");
    const request = expected ? store.getAll() : store.count();
    request.onsuccess = () => {
      if (!expected) return resolve(request.result);
      const rows = request.result;
      resolve(rows.some(row => row.failure && row.body.item?.text === expected) ? rows.length : null);
    };
    request.onerror = () => reject(request.error);
    db.close();
  };
}), text);

// Poll the actual value. A pending IndexedDB promise is itself truthy.
export async function waitForQueue(page, count, text) {
  const deadline = Date.now()+9000;
  let size;
  do {
    size = await queueSize(page, text);
    if (size === count) return;
    await page.waitForTimeout(25);
  } while (Date.now() < deadline);
  assert.equal(size,count,"Unexpected pending write count");
}

export async function draw(p, y) {
  await p.keyboard.press("p");
  await p.waitForSelector(".tool-pen");
  await p.mouse.move(330,y);
  await p.mouse.down();
  await p.mouse.move(400,y+21,{steps:5});
  await p.mouse.move(460,y+6,{steps:5});
  await p.mouse.up();
}

export async function checkReconnect([a,b], db, id, attempts) {
  const state = () => ({...db.prepare("SELECT revision,generation FROM rooms WHERE id=?").get(id),
    count:db.prepare("SELECT count(*) AS n FROM items WHERE room=? AND deleted=0").get(id).n});
  const route = "**/api/board/" + id + "/stroke";
  const offline = r => r.abort("internetdisconnected");
  a.on("dialog", dialog => dialog.accept());
  await Promise.all([saved(a), saved(b)]);
  const initial = state();
  await Promise.any([a,b].map(p=>p.waitForFunction(()=>window.rtcAttempts > 0)));
  await draw(a,195);
  await b.waitForFunction(() => window.events.base[0]);
  await saved(a);
  await waitForQueue(a,0);
  assert.deepEqual(state(), {...initial, revision:initial.revision+1, count:1});
  assert.equal(attempts.length,2);
  assert.equal(attempts[0],attempts[1]);
  console.log("PASS lost acknowledgement, identical operation ID, one committed object");

  await a.route(route, offline);
  await draw(a,240);
  await waitForQueue(a,1);
  assert.equal(state().count,1);
  // Release only after the previous page is gone. Playwright keeps routes across reloads.
  await a.reload({waitUntil:"commit"});
  await a.unroute(route,offline);
  await b.waitForFunction(() => window.events.base[1]);
  await saved(a);
  await waitForQueue(a,0);
  assert.deepEqual(state(), {...initial,revision:initial.revision+2,count:2});
  console.log("PASS reload before delivery, IndexedDB recovery and peer sync");

  assert.ok(attempts.slice(2).every(x => x === attempts[2] && x !== attempts[0]));
  const beforeClear = attempts.length;
  await a.route(route,offline);
  await draw(a,285);
  await waitForQueue(a,1);
  await button(b,"Меню доски").click();
  await button(b,"Очистить доску").click();
  await button(b.getByRole("dialog"),"Очистить доску").click();
  await saved(b);
  assert.equal(state().generation,initial.generation+1);
  assert.equal(state().count,0);
  await a.reload({waitUntil:"commit"});
  await a.unroute(route,offline);
  const download = a.getByRole("button",{name:/Скачать черновики \(1\)/}).first();
  await download.waitFor();
  const [file] = await Promise.all([a.waitForEvent("download"), download.click()]);
  const data = JSON.parse(await readFile(await file.path(),"utf8"));
  assert.equal(data.roomId,id);
  assert.equal(data.operations.length,1);
  const command = data.operations[0].command;
  assert.equal(command.generation,initial.generation);
  assert.equal(command.item.kind,"stroke");
  assert.ok(command.item.points.length > 1);
  assert.equal(state().count,0);
  await waitForQueue(a,1);
  assert.equal(attempts.length,beforeClear);
  console.log("PASS cleared room stays empty, offline stroke retained and exportable");
}
