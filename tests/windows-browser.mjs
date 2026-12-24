import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

export async function checkWindows([page, peer], sql, room) {
  const byName = (p, name) => p.getByRole("button", { name, exact:true });
  const saved = (p) => p.getByText("Всё сохранено", {exact:true}).waitFor();
  const read = sql.prepare("SELECT payload FROM items WHERE room=? AND kind='stroke' AND deleted=0");
  const strokes = () => read.all(room).map(row => JSON.parse(row.payload));
  async function expectCount(n) {
    for(let retry=0;retry<100 && strokes().length!==n;retry++) await wait(60);
    assert.equal(strokes().length,n);
    await saved(page);
  }
  await Promise.all([page,peer].map(saved));
  for (const [p, undo, redo, paste, del] of [
    [page, "Ctrl+Z", "Ctrl+Y", "Ctrl+V", "Del"],
    [peer, "⌘Z", "⇧⌘Z", "⌘V", "⌫"],
  ]) {
    assert.ok((await byName(p,"Отменить").getAttribute("title")).includes(undo));
    assert.ok((await byName(p,"Повторить").getAttribute("title")).includes(redo));
    assert.equal(await p.locator(".toolbar").getByRole("button", {name:/изображени/i}).count(),0);
    await byName(p,"Справка").click();
    const grid = p.locator(".shortcut-grid");
    assert.deepEqual((await grid.locator("kbd").allTextContents()).slice(-4),[undo,redo,del,paste]);
    const help = p.getByRole("dialog");
    assert.equal(await help.getByRole("heading").innerText(), "Инструменты и сочетания клавиш");
    assert.doesNotMatch(await help.innerText(), /без регистрации/i);
    for(const width of [1250, 430]) {
      await p.setViewportSize({width,height:840});
      await grid.waitFor();
      assert.ok(await grid.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
    }
    await p.setViewportSize({width:1250,height:840});
    await p.keyboard.press("Escape");
    await byName(p, "Поделиться").click();
    const dialog = p.getByRole("dialog");
    assert.equal(await dialog.locator("p").first().textContent(),"Отправьте ссылку — и начните работать на одной доске.");
    assert.equal(await dialog.getByRole("heading").innerText(), "Пригласить на доску");
    assert.doesNotMatch(await dialog.innerText(), /без регистрации/i);
    assert.equal(await p.locator("#share-link").inputValue(),p.url());
    await p.keyboard.press("Escape");
  }
  console.log("PASS platform hints, dialog widths and invitation without registration text");
  await page.keyboard.press("p");
  const canvas = page.locator(".board-surface");
  const pen = (type, x, y, options={}) => canvas.evaluate((el, {type,x,y,options}) => {
    const e = new PointerEvent(type, {
      pointerType:"pen",pointerId:34,clientX:x,clientY:y,button:0,buttons:1,pressure:0.4,
      isPrimary:true,bubbles:true,cancelable:true,...options,
    });
    el.dispatchEvent(e);
  },{type,x,y,options});
  await pen("pointermove",400,300,{buttons:0,button:-1,pressure:0});
  await pen("pointerdown",400,300,{button:2,buttons:2});
  await pen("pointerup",400,300,{button:2,buttons:0});
  assert.equal(strokes().length,0);

  // Chromium generates real pointer events, including pen pressure and tilt, on a tablet layout.
  const cdp = await page.context().newCDPSession(page);
  const stylus = (type, x, force) => cdp.send("Input.dispatchMouseEvent", {
    type, x, y:x===520 ? 292 : 320, pointerType:"pen", button:"left", buttons:type==="mouseReleased"?0:1,
    clickCount:1, force, tiltX:18, tiltY:-12,
  });
  await stylus("mousePressed", 450, 0.15);
  await pen("pointerdown",620,370,{pointerId:81,pointerType:"touch",width:50,height:60});
  await stylus("mouseMoved",520,0.5);
  await pen("pointerup",620,370,{pointerId:81,pointerType:"touch",buttons:0});
  await stylus("mouseMoved",595,0.85);
  await stylus("mouseReleased",635,0);
  await expectCount(1);
  assert.ok(strokes()[0].points.length>=3);
  assert.deepEqual(strokes()[0].points.at(-1).slice(0,2),[185,0]);
  assert.equal(strokes()[0].x,450);
  assert.equal(strokes()[0].y,320);
  await page.keyboard.press("Control+z");
  await expectCount(0);
  await page.keyboard.press("Control+y");
  await expectCount(1);
  await page.keyboard.press("Control+z");
  await expectCount(0);
  await page.keyboard.press("Control+Shift+z");
  await expectCount(1);
  await byName(page,"Поделиться").click();
  await page.locator("#share-link").focus();
  await page.keyboard.press("Control+z");
  await wait(180);
  assert.equal(strokes().length,1);
  await page.keyboard.press("Escape");

  // The inverted end erases along a path. Cancel must roll back the whole gesture.
  for (const cancel of [true,false]) {
    await pen("pointerdown",510,260,{button:5,buttons:32});
    await pen("pointermove",510,335,{button:-1,buttons:32});
    await pen(cancel?"pointercancel":"pointerup",510,350,{button:5,buttons:0});
    if (cancel) {
      await wait(180);
      assert.equal(strokes().length,1);
    }
  }
  await expectCount(0);
  assert.ok(await canvas.evaluate(el=>el.classList.contains("tool-pen")));
  await page.keyboard.press("Control+z");
  await expectCount(1);
  await pen("pointerdown",460,430);
  await pen("pointermove",570,430);
  await pen("pointercancel",0,0,{buttons:0});
  await expectCount(2);
  assert.ok(strokes().some(s => s.y===430 && s.points.at(-1)[0]>=100));
  console.log("PASS pen, palm rejection, hover, barrel, eraser, cancellation, Ctrl+Y and Ctrl+Shift+Z");

  await page.mouse.move(480,510);
  await page.mouse.down();
  await page.mouse.move(650,520,{steps:5});
  await page.mouse.up();
  await expectCount(3);
  await page.touchscreen.tap(510,580);
  await expectCount(4);
  await page.mouse.move(675,355);
  const initial = await page.locator(".zoom-value").textContent();
  await page.keyboard.down("Control");
  await page.mouse.wheel(0,-55);
  await page.keyboard.up("Control");
  await page.waitForFunction(value=>document.querySelector(".zoom-value").textContent!==value,initial);
  await peer.reload();
  await saved(peer);
  assert.equal(strokes().length,4);
  console.log("PASS mouse, touch after pen, Ctrl+wheel and reload");
}
