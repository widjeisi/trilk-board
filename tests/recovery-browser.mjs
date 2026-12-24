import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });
const saved = (p) => p.getByText("Всё сохранено", { exact: true }).waitFor();
const note = (p, text) => p.locator(".board-note").filter({ hasText: text });
const edit = async (p, text) => {
  await p.getByRole("textbox", { name: "Текст", exact: true }).fill(text);
  await button(p, "Готово").click();
  await saved(p);
};
const openClear = async (page) => {
  await button(page, "Меню доски").click();
  await button(page, "Очистить доску").click();
  await page.getByRole("dialog").waitFor();
};
const confirm = (page) => button(page.getByRole("dialog"), "Очистить доску").click();

import { waitForQueue } from "./reconnect-browser.mjs";
const unsent = (p) => p.locator(".save-status").getByText("Есть неотправленные изменения").waitFor();
async function discard(p) {
  p.once("dialog", (d) => d.accept());
  await button(p, "Удалить черновик").click();
  await p.getByRole("dialog").waitFor({ state: "detached" });
  await waitForQueue(p, 0);
  await saved(p);
}
export async function checkRecovery([a, b], db, id, expire) {
  const items = () =>
    db
      .prepare("SELECT payload FROM items WHERE room=? AND deleted=0")
      .all(id)
      .map((r) => JSON.parse(r.payload));
  await Promise.all([saved(a), saved(b)]);
  await button(a, "Меню доски").click();
  await a.keyboard.press("Escape");
  assert.equal(await a.locator(".board-menu").count(), 0);
  assert.ok(await button(a, "Меню доски").evaluate((el) => el === document.activeElement));

  // Wait for the IndexedDB checkpoint before leaving. No Done click or server write.
  await a.keyboard.press("t");
  await a.mouse.click(535, 300);
  await a.locator(".inline-input").fill("In progress");
  await waitForQueue(a, 1);
  await a.locator(".inline-input").fill("Revised before reload");
  await waitForQueue(a, 1, "Revised before reload");
  await a.reload();
  await unsent(a);
  await button(a, "Просмотреть").click();
  assert.equal(await a.locator(".draft-list textarea").inputValue(), "Revised before reload");
  assert.equal(items().length, 0);
  await discard(a);
  await a.keyboard.press("n");
  await a.mouse.click(400, 360);
  await a.locator(".inline-input").fill("Cancel this note");
  await waitForQueue(a, 1);
  await a.keyboard.press("Escape");
  await waitForQueue(a, 0);
  assert.equal(items().length, 0);
  console.log("PASS local-only editor checkpoint, latest text after reload, explicit discard and Escape");

  await a.keyboard.press("n");
  await a.mouse.click(425, 260);
  await a.locator(".inline-input").fill("Shared");
  await waitForQueue(a, 1);
  await button(a, "Готово").click();
  await saved(a);
  await waitForQueue(a, 0);
  await note(b, "Shared").waitFor();
  await b.keyboard.press("t");
  await b.mouse.click(720, 420);
  await b.locator(".inline-input").fill("Local draft");
  await waitForQueue(b, 1);
  await b.locator(".save-status").getByText("Редактирование").waitFor();
  await openClear(a);
  await confirm(a);
  await unsent(b);
  await waitForQueue(b, 1);
  assert.equal(items().length, 0);
  await button(b, "Просмотреть").click();
  assert.equal(await b.locator(".draft-list textarea").inputValue(), "Local draft");
  await button(b, "Открыть как копию").click();
  assert.equal(await b.locator(".inline-input").innerText(), "Local draft");
  await b.keyboard.press("Escape");
  await unsent(b);
  assert.equal(items().length, 0);
  await button(b, "Просмотреть").click();
  await discard(b);
  await saved(a);

  await a.keyboard.press("n");
  await a.mouse.click(425, 260);
  await edit(a, "Shared again");
  await note(b, "Shared again").waitFor();
  await a.mouse.dblclick(465, 300);
  await b.keyboard.press("v");
  await b.mouse.dblclick(465, 300);
  await b.locator(".inline-input").fill("Second version");
  await edit(a, "First version");
  await button(b, "Готово").click();
  await unsent(b);
  await b.locator(".error-banner").getByText("Закрыть").click();
  await unsent(b);
  assert.equal(items()[0].text, "First version");
  await waitForQueue(b, 1);
  await b.reload();
  await unsent(b);
  await button(b, "Просмотреть").click();
  assert.equal(await b.locator(".draft-list textarea").inputValue(), "Second version");
  await discard(b);

  await b.keyboard.press("g");
  await button(b, "Произвольный треугольник").click();
  await b.mouse.click(470, 560);
  await b.mouse.click(680, 560);
  const guide = b.locator(".construction-guide");
  await guide.filter({ hasText: "3 из 3" }).waitFor();
  await openClear(a);
  await confirm(a);
  await b.locator(".board-note").waitFor({ state: "detached" });
  await guide.filter({ hasText: "3 из 3" }).waitFor({ state: "detached" });
  await saved(b);
  await b.mouse.click(530, 400);
  await guide.filter({ hasText: "2 из 3" }).waitFor();
  assert.equal(items().length, 0);
  await saved(a);
  await a.keyboard.press("n");
  await a.mouse.click(510, 360);
  await a.locator(".inline-input").fill("Unfinished note");
  await a.locator(".save-status").getByText("Редактирование").waitFor();
  expire();
  await a.waitForSelector("#board-password");
  await waitForQueue(a, 1);
  a.once("dialog", (d) => d.accept());
  await a.fill("#board-password", "123456");
  await a.click(".access-submit");
  await unsent(a);
  await button(a, "Просмотреть").click();
  assert.equal(await a.locator(".draft-list textarea").inputValue(), "Unfinished note");
  await discard(a);
  assert.equal(items().length, 0);
  console.log("PASS expired session during note editing, recovery after re-login");
  console.log(
    "PASS Escape focus, interrupted text, explicit recovery, 409, reload, draft deletion and construction reset",
  );
}
