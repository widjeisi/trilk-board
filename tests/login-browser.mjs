import assert from "node:assert/strict";

const saved = p => p.getByText("Всё сохранено", {exact:true}).waitFor();
const button = (p,name)=>p.getByRole("button",{name,exact:true});
const pass = p => p.locator("#board-password");
const submit = p => p.locator(".access-submit");
const name = p => p.locator("#participant-name");
const modal = p => p.getByRole("dialog");

export async function checkLogin([a,b],room) {
  await Promise.all([a,b].map(p => pass(p).waitFor()));
  for(const [width,height] of [[320,568],[568,320],[390,844],[1250,840]]) {
    await a.setViewportSize({width,height});
    assert.ok(await a.locator(".access-page").evaluate(el => el.scrollWidth<=el.clientWidth),
      "Login must fit "+width);
    await submit(a).scrollIntoViewIfNeeded();
    const box = await submit(a).boundingBox();
    assert.ok(box.y+box.height <= height+1 && box.y>=0);
  }
  assert.ok(await submit(a).isDisabled());
  await pass(a).fill("   ");
  assert.ok(await submit(a).isDisabled());
  await pass(a).fill("incorrect");
  await button(a,"Показать пароль").click();
  assert.equal(await pass(a).getAttribute("type"),"text");
  await button(a,"Скрыть пароль").click();
  assert.equal(await pass(a).getAttribute("type"),"password");
  const start = performance.now();
  await submit(a).click();
  await a.getByRole("alert").filter({hasText:"Неверный пароль"}).waitFor({timeout:3000});
  const elapsed = Math.round(performance.now()-start);
  assert.ok(await pass(a).evaluate(el => el === document.activeElement && el.selectionEnd===el.value.length));
  assert.ok(await submit(a).isEnabled());
  console.log("PASS login layout 320–1250, empty password, visibility, invalid password feedback in", elapsed, "ms");

  // A delayed answer for a previous value must not override a correction.
  let release, entered;
  const waiting = new Promise(resolve=>{entered=resolve;});
  const gate = new Promise(resolve=>{release=resolve;});
  await a.route("**/api/access", async r => {
    entered();
    await gate;
    await r.fulfill({status:401,json:{error:"old"}}).catch(()=>{});
  },{times:1});
  await Promise.all([waiting, submit(a).click()]);
  await pass(a).fill("123456");
  assert.ok(await submit(a).isEnabled());
  release();
  const longName = "И".repeat(27)+"🪴";
  await name(a).fill(longName+"лишнее");
  assert.equal(await name(a).inputValue(),longName);
  await name(b).fill("   ");
  await pass(b).fill("123456");
  for(const p of [a,b]) {
    await pass(p).press("Enter");
    await saved(p);
  }
  assert.equal(await a.locator(".avatar.self").textContent(),"ИИ");
  assert.equal(await b.locator(".avatar.self").textContent(),"ПО");
  await a.locator('.avatar[title="Пользователь"]').waitFor();
  await b.locator('.avatar[title="'+longName+'"]').waitFor();
  await a.locator(".avatar.self").click();
  const field = modal(a).locator("input");
  assert.equal(await field.inputValue(),longName);
  await field.fill("Лена");
  await field.press("Enter");
  await b.locator('.avatar[title="Лена"]').waitFor();
  console.log("PASS corrected password, name and default, peer presence and name change");

  const title = "Д".repeat(79)+"🙂";
  await a.locator(".board-title").click();
  await field.fill(title+"лишнее");
  assert.equal(await field.inputValue(),title);
  await field.press("Enter");
  await b.locator(".board-title").filter({hasText:title}).waitFor();
  await saved(a);
  await a.reload();
  await saved(a);
  assert.equal(await a.locator(".board-title span").textContent(),title);
  assert.equal(await a.locator(".avatar.self").textContent(),"ЛЕ");
  await a.evaluate(()=>Object.defineProperty(navigator,"clipboard",{
    value:{writeText:async()=>{throw Error("clipboard disabled");}}
  }));
  await button(a,"Поделиться").click();
  const link = modal(a).locator("#share-link");
  assert.equal(new URL(await link.inputValue()).searchParams.get("board"),room);
  await modal(a).locator(".primary-button").click();
  assert.ok(await link.evaluate(el=>el.selectionStart===0 && el.selectionEnd===el.value.length));
  await a.keyboard.press("Escape");
  assert.ok(await modal(a).isHidden());
  console.log("PASS Unicode title, reload, sharing fallback without clipboard");
  await button(a,"Меню доски").click();
  await button(a,"Новая доска").click();
  await a.waitForURL(url => url.searchParams.has("board") && url.searchParams.get("board") !== room);
  await saved(a);
  const newBoard = a.url();
  assert.equal(await a.locator(".board-title span").textContent(),"Новая доска");
  assert.equal(await a.locator(".board-note").count(),3);
  assert.equal(await b.locator(".board-title span").textContent(),title);
  assert.equal(await b.locator(".board-note").count(),0);
  await a.goBack();
  await saved(a);
  assert.equal(await a.locator(".board-title span").textContent(),title);
  await a.goto(newBoard);
  await saved(a);
  await button(a,"Меню доски").click();
  await button(a,"Закрыть доступ на устройстве").click();
  await pass(a).waitFor();
  await a.reload();
  await pass(a).waitFor();
  assert.equal(await a.locator(".board-note").count(),0);
  await pass(a).fill("123456");
  await submit(a).click();
  await saved(a);
  assert.equal(await a.locator(".board-note").count(),3);
  console.log("PASS new board, default title, room isolation, history, sign out and sign in");
}
