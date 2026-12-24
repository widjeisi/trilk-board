import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const saved = p => p.getByText("Всё сохранено", { exact: true }).waitFor();
const note = (p, text) => p.locator(".board-note").filter({hasText: text});
const edit = async (p, text) => {
  await p.getByRole("textbox", {name: "Текст", exact: true}).fill(text);
  await button(p, "Готово").click();
  await saved(p);
};
const openClear = async page => {
  await button(page, "Меню доски").click();
  await button(page, "Очистить доску").click();
  await page.getByRole("dialog").waitFor();
};
const confirm = page => button(page.getByRole("dialog"), "Очистить доску").click();

export async function checkEditing([a, b], db, room) {
  const objects = () => db.prepare("SELECT payload FROM items WHERE room=? AND deleted=0").all(room).map(r => JSON.parse(r.payload));
  const state = () => db.prepare("SELECT revision,generation FROM rooms WHERE id=?").get(room);
  const results = {};
  await Promise.all([a, b].map(saved));
  await a.keyboard.press("n");
  await a.mouse.click(425,260);
  await edit(a,"Жёлтый");
  await note(b,"Жёлтый").waitFor();
  const original = objects()[0].color;
  await a.mouse.dblclick(460,300);
  await button(a,"Цвет стикера").click();
  await button(a,"Цвет стикера #e6f1ed").click();
  await edit(a,"Зелёный");
  await note(b,"Зелёный").waitFor();
  assert.equal(objects()[0].color,"#e6f1ed");
  await button(a,"Отменить").click();
  await note(b,"Жёлтый").waitFor();
  results.colorRestored = objects()[0].color === original;
  await button(a,"Повторить").click();
  await note(b,"Зелёный").waitFor();
  assert.equal(objects()[0].color,"#e6f1ed");
  await a.mouse.dblclick(460,300);
  await a.locator(".inline-input").fill("Отменённая правка");
  await a.keyboard.press("Escape");
  assert.equal(objects()[0].text, "Зелёный");
  await openClear(a);
  await b.keyboard.press("t");
  await b.mouse.click(740,510);
  await edit(b,"Новая запись");
  await a.locator(".board-text").filter({hasText:"Новая запись"}).waitFor();
  const samples = await a.locator(".board-text").evaluate(el => {
    const probe = el.cloneNode(true);
    el.parentNode.append(probe);
    const samples = [400, 350, 411].map(x => {
      probe.style.left = x + "px";
      const style = getComputedStyle(probe);
      return [style.letterSpacing,style.lineHeight,probe.offsetWidth];
    });
    probe.remove();
    return samples;
  });
  assert.deepEqual(samples[0],samples[1],"Text at x=350 must not change typography");
  assert.deepEqual(samples[0],samples[2],"Text at x=411 must not change typography");
  const before = state();
  await confirm(a);
  await a.getByRole("dialog").waitFor({state:"detached"});
  await saved(a);
  results.staleClearCancelled = state().revision === before.revision && objects().length === 2;
  console.log(results);
  assert.ok(results.staleClearCancelled, "An old confirmation must not clear another participant's newer work");
  assert.ok(results.colorRestored, "Undo must restore the original color and text together");
  await openClear(a);
  await confirm(a);
  await note(b,"Зелёный").waitFor({state:"detached"});
  await saved(a);
  assert.equal(objects().length, 0);
  assert.equal(state().generation, before.generation+1);
  for (const p of [a,b]) {
    await p.reload();
    await saved(p);
    assert.equal(await p.locator(".board-note,.board-text").count(), 0);
    assert.ok(await button(p,"Отменить").isDisabled());
  }
  console.log("PASS color, edit/cancel, undo, redo, concurrent clear, generation and reload");
  await checkInlineEditing(a, b, objects);
  await checkFragments(a, b, objects);
}

async function checkInlineEditing(page, peer, objects) {
  const editor = page.locator(".inline-input");
  const grip = side => page.locator(".inline-box .text-grip." + side);
  const drag = async (handle, dx, dy = 0) => {
    const box = await handle.boundingBox();
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + dx, y + dy, { steps: 6 });
    await page.mouse.up();
  };
  const selected = page.locator(".selection-box");
  const text = "Длинная строка с переносом по словам";
  const result = text + "\n\nПлан 😊";
  await page.keyboard.press("t");
  await page.mouse.click(420, 220);
  await editor.waitFor();
  assert.equal(await page.getByRole("dialog").count(), 0);
  assert.ok(await editor.evaluate(el => el === document.activeElement));
  const box = await editor.boundingBox();
  assert.ok(Math.abs(box.x - 420) < 1 && Math.abs(box.y - 220) < 1);
  await page.keyboard.insertText(text);
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await page.keyboard.insertText("План 😊");
  assert.equal(await editor.evaluate(el => Array.from(el.children, line => line.textContent).join("\n")), result);
  const initial = await editor.boundingBox();
  await drag(grip("right"), -150);
  const narrow = await editor.boundingBox();
  assert.ok(narrow.height > initial.height && narrow.width < initial.width - 140);
  await button(page, "По центру").click();
  await page.keyboard.press("ControlOrMeta+a");
  await button(page, "Полужирный").click();
  await button(page, "Курсив").click();
  await button(page, "Подчёркивание").click();
  const formatting = locator => locator.evaluate(el => {
    const style = getComputedStyle(el);
    return [style.fontStyle, style.textDecorationLine];
  });
  assert.deepEqual(await formatting(editor.locator("u").first()), ["italic", "underline"]);
  await button(page, "Увеличить шрифт").click();
  assert.equal(objects().length, 0, "Typing and resizing stay local until the edit is committed");
  await page.mouse.click(900, 620);
  await peer.locator(".board-text").waitFor();
  await saved(page);
  const first = objects()[0];
  assert.equal(first.text, result);
  assert.equal(first.bold, true);
  assert.equal(first.italic, true);
  assert.equal(first.underline, true);
  assert.equal(first.size, 26);
  assert.equal(first.align, "center");
  const rendered = p => p.locator(".board-text").evaluate(el => ({
    font: getComputedStyle(el).fontStyle, decoration: getComputedStyle(el).textDecorationLine,
    alignment: getComputedStyle(el).textAlign, width: el.offsetWidth, height: el.offsetHeight, rows: el.innerText,
  }));
  const original = await rendered(page);
  assert.equal(original.alignment, "center");
  assert.equal(original.font, "italic");
  assert.equal(original.decoration, "underline");
  assert.ok(original.rows.includes("\n\n"));
  assert.deepEqual(await rendered(peer), original);
  await drag(selected.locator(".text-grip.left"), -75);
  await saved(page);
  const wider = objects()[0];
  assert.ok(wider.w > first.w && Math.abs(wider.x + wider.w - first.x - first.w) < 0.1);
  await button(page, "Отменить").click();
  await saved(page);
  assert.deepEqual(await rendered(page), original);
  await page.mouse.dblclick(460, 246);
  assert.equal(await editor.evaluate(el => Array.from(el.children, line => line.textContent).join("\n")), result);
  await drag(grip("left"), -50);
  await editor.fill("Отмена");
  await page.keyboard.press("Escape");
  assert.deepEqual(await rendered(page), original);
  await page.reload();
  await saved(page);
  assert.deepEqual(await rendered(page), original);
  await page.keyboard.press("v");
  const restored = await page.locator(".board-text").boundingBox();
  await page.mouse.dblclick(restored.x + restored.width / 2, restored.y + 16);
  await editor.waitFor();
  const rowHeight = () => editor.evaluate(el => getComputedStyle(el).lineHeight);
  const originalLineHeight = await rowHeight();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Control+i");
  await page.keyboard.press("Meta+u");
  assert.equal(await editor.locator("u, em").count(), 0);
  assert.equal(await rowHeight(), originalLineHeight);
  await page.keyboard.press("Control+Enter");
  await saved(page);
  await peer.waitForFunction(() => getComputedStyle(document.querySelector(".board-text")).fontStyle === "normal");
  assert.deepEqual(await formatting(peer.locator(".board-text")), ["normal", "none"]);
  assert.equal(objects()[0].text, result);
  await button(page, "Отменить").click();
  await saved(page);
  assert.deepEqual(await rendered(page), original);

  await page.keyboard.press("n");
  await page.mouse.click(688, 226);
  await editor.fill("Первый пункт\nВторой пункт");
  await drag(grip("right"), 90);
  await drag(grip("bottom"), 0, 65);
  await button(page, "По правому краю").click();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Meta+b");
  await editor.dispatchEvent("keydown", { key: "ш", code: "KeyI", metaKey: true });
  await editor.dispatchEvent("keydown", { key: "г", code: "KeyU", ctrlKey: true });
  assert.deepEqual(await formatting(editor.locator("u").first()), ["italic", "underline"]);
  await page.keyboard.press("Control+Enter");
  await peer.locator(".board-note").waitFor();
  const sticker = objects().find(i => i.kind === "note");
  assert.equal(sticker.align, "right");
  assert.ok(sticker.bold && sticker.italic && sticker.underline);
  assert.deepEqual(await formatting(peer.locator(".board-note > div").first()), ["italic", "underline"]);
  assert.ok(sticker.w > 215 && sticker.h > 240);
  assert.equal(await peer.locator(".board-note").evaluate(el => getComputedStyle(el).textAlign), "right");
  await page.keyboard.press("t");
  await page.mouse.click(320, 201);
  await page.mouse.click(670, 710);
  assert.equal(await editor.count(), 0);
  assert.equal(objects().length, 2);
  console.log("PASS inline typing, formatting, shortcuts, wrap, alignment, resizing, cancel, undo, sync and reload");
}

async function checkFragments(page, peer, objects) {
  const editor = page.locator(".inline-input");
  const press = key => page.keyboard.press(key);
  const click = label => button(page, label).click();
  const selectWord = async word => {
    const points = await editor.evaluate((el, word) => {
      const node = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode();
      const start = node.textContent.indexOf(word);
      const range = document.createRange();
      range.setStart(node, start);
      range.setEnd(node, start + word.length);
      const box = range.getBoundingClientRect();
      return [box.left + 1, box.right - 1, box.top + box.height / 2];
    }, word);
    await page.mouse.move(points[0], points[2]);
    await page.mouse.down();
    await page.mouse.move(points[1], points[2], { steps: 9 });
    await page.mouse.up();
    assert.equal(await page.evaluate(() => getSelection().toString()), word);
  };

  await press("t");
  await page.mouse.click(284, 520);
  await editor.fill("Раз два три");
  await selectWord("два");
  await click("Полужирный");
  await press("Meta+i");
  assert.equal(await page.evaluate(() => getSelection().toString()), "два");
  assert.equal(await editor.locator("strong em").textContent(), "два");
  await press("ControlOrMeta+z");
  assert.equal(await editor.locator("em").count(), 0);
  await press("ControlOrMeta+Shift+z");
  assert.equal(await editor.locator("strong em").textContent(), "два");
  await press("ControlOrMeta+a");
  await press("ArrowRight");
  await press("Control+u");
  await page.keyboard.insertText("!");
  assert.equal(await editor.locator("u").textContent(), "!");
  await press("Shift+ArrowLeft");
  assert.equal(await page.evaluate(() => getSelection().toString()), "!");
  await press("Control+b");
  assert.equal(await editor.locator("strong u").textContent(), "!");
  await press("Control+b");
  await click("Готово");
  await saved(page);
  assert.equal(objects().find(i => i.text?.startsWith("Раз"))?.text, "Раз два три!");
  const label = peer.locator(".board-text").filter({ hasText: "Раз два три!" });
  await label.waitFor();
  const styles = el => el.locator("span").evaluateAll(spans => spans.map(span => {
    const s = getComputedStyle(span);
    return [span.textContent, Number(s.fontWeight), s.fontStyle, s.textDecorationLine];
  }));
  assert.deepEqual(await styles(label), [
    ["Раз ", 400, "normal", "none"], ["два", 750, "italic", "none"],
    [" три", 400, "normal", "none"], ["!", 400, "normal", "underline"],
  ]);
  const { id, runs: savedRuns } = objects().find(i => i.text === "Раз два три!");
  assert.deepEqual(savedRuns, [[4, 0], [7, 3], [11, 0], [12, 4]]);
  await page.mouse.dblclick(310, 532);
  assert.equal(await editor.locator("strong em").textContent(), "два");
  // Allow a paint between keys so the editor can react to selectionchange.
  const selectionAfterPaint = () => page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return getSelection().toString();
  });
  await press("ControlOrMeta+a");
  assert.equal(await selectionAfterPaint(), "Раз два три!");
  await press("ArrowLeft");
  assert.equal(await selectionAfterPaint(), "", "ArrowLeft must collapse Select All before inserting text");
  await page.keyboard.insertText("😊 ");
  assert.equal(await editor.textContent(), "😊 Раз два три!");
  await press("Control+Enter");
  await saved(page);
  const updated = objects().find(i => i.id === id);
  assert.equal(updated?.text, "😊 Раз два три!");
  assert.deepEqual(updated.runs, savedRuns.map(([end, mask]) => [end + 3, mask]));

  await press("n");
  await page.mouse.click(705, 530);
  await editor.fill("Урок на завтра\n\nУрок на сегодня");
  await selectWord("завтра");
  await click("Подчёркивание");
  await click("Цвет стикера");
  assert.equal(await page.locator(".inline-palette button").count(), 18);
  await click("Цвет стикера #a5ede4");
  await click("Курсив");
  await click("Готово");
  await saved(page);
  await peer.reload();
  await saved(peer);
  const note = peer.locator(".board-note").filter({hasText: "завтра"});
  const sticker = objects().find(i => i.text?.includes("завтра"));
  assert.equal(sticker.color, "#a5ede4");
  assert.equal(sticker.text,"Урок на завтра\n\nУрок на сегодня");
  assert.deepEqual(await styles(note), [
    ["Урок на ", 400, "normal", "none"], ["завтра", 400, "italic", "underline"],
    ["Урок на сегодня", 400, "normal", "none"],
  ]);
  console.log("PASS mouse selection, mixed marks, typing at caret, emoji insertion, sticky palette, sync and reload");
}
