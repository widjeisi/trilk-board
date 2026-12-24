import assert from "node:assert/strict";

export async function checkNoteLayout([author, peer]) {
  const button = (page,name) => page.getByRole("button", {name,exact:true});
  const saved = page => page.getByText("Всё сохранено",{exact:true}).waitFor();
  const text = "План\n" + "Сверхдлиннаястрока".repeat(4) + "\n" + "слово ".repeat(19) + "😀 Конец";
  await Promise.all([author,peer].map(saved));
  await author.keyboard.press("n");
  await author.mouse.click(500,200);
  const editor = author.locator(".inline-input");
  await editor.fill(text);
  await button(author,"Готово").click();
  await peer.locator(".board-note").waitFor();
  for (const p of [author,peer]) {
    const box = await p.locator(".board-note").evaluate(el => ({
      clipped: el.scrollWidth > el.clientWidth || el.lastElementChild.offsetTop + el.lastElementChild.offsetHeight > el.clientHeight - 12,
      sizes: [el.scrollWidth,el.clientWidth,el.scrollHeight,el.clientHeight],
      bottom: el.getBoundingClientRect().bottom,
      text: el.innerText.replace(/\s/g,""),
    }));
    assert.equal(box.clipped,false,"Long note is clipped " + box.sizes);
    assert.equal(box.text,text.replace(/\s/g,""));
    assert.ok(box.bottom > 400);
    assert.ok(box.bottom < 800);
  }
  await author.mouse.dblclick(535,420);
  assert.equal(await editor.evaluate(el => Array.from(el.children, line => line.textContent).join("\n")),text,"The expanded part is also editable");
  await editor.fill("x".repeat(3001));
  assert.ok(await button(author,"Готово").isDisabled());
  assert.equal((await editor.evaluate(el => Array.from(el.children, line => line.textContent).join("\n"))).length,3001);
  await author.keyboard.press("Escape");
  await peer.reload();
  await saved(peer);
  assert.equal(await peer.locator(".board-note").count(),1);
  const download = peer.waitForEvent("download");
  await button(peer,"Меню доски").click();
  await button(peer,"Экспортировать PNG").click();
  const file = await download;
  const {readFile} = await import("node:fs/promises");
  const png = await readFile(await file.path());
  const size = await peer.locator(".board-note").evaluate(el => [el.offsetWidth,el.offsetHeight]);
  for (const [index,dimension] of size.entries()) {
    assert.ok(Math.abs(png.readUInt32BE(16+index*4) - (dimension+80)*2) <= 2);
  }
  console.log("PASS long Cyrillic and emoji note, bounds, editing, over-limit input, reload and PNG");
}
