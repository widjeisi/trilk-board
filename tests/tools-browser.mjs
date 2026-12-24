import assert from "node:assert/strict";

async function checkLogin(page, boardUrl, invitation, name) {
  const posts = [];
  let authorized = false;
  const valid = invitation ? "a".repeat(20) : "local-only";
  await page.route("**/api/access", async route => {
    const request = route.request();
    if (request.method() === "POST") {
      const data = request.postDataJSON();
      posts.push(data);
      if (data.password === "z".repeat(20)) return; // Outstanding until edit or timeout.
      authorized = data.password === valid;
      if (!authorized) return route.fulfill({status: 401, json: {authorized}});
    }
    await route.fulfill({json: {authorized, invitation}});
  });
  await page.goto(boardUrl);
  const input = page.locator("#board-password");
  const submit = page.locator(".access-submit");
  const error = page.locator("#access-error");
  await input.waitFor();
  assert.equal(await page.locator(".access-card > p").count(), 0);
  assert.equal(await page.locator(".access-brand b").evaluate(el => getComputedStyle(el).fontWeight), "560");
  const mark = await page.locator(".layer-mark g").evaluate(el => {
    const box = el.getBoundingClientRect(), icon = el.ownerSVGElement.getBoundingClientRect();
    return [box.x + box.width / 2 - icon.x - icon.width / 2, box.y + box.height / 2 - icon.y - icon.height / 2];
  });
  assert.ok(mark.every(offset => Math.abs(offset) < 0.1));
  await page.getByLabel("Имя", { exact: true }).fill(name);
  if (invitation) {
    await input.fill("short");
    await submit.click();
    await error.waitFor();
    assert.equal(posts.length, 0);
    await input.fill("b".repeat(20));
    await submit.click();
    await error.waitFor();
    assert.match(await error.textContent(), /Неверный пароль/);
    assert.equal(posts.length, 1);
    await input.fill("z".repeat(20));
    await submit.click();
    await input.fill("correction");
    assert.ok(await submit.isEnabled());
    await input.fill("z".repeat(20));
    await submit.click();
    await error.waitFor({timeout: 8500});
    assert.match(await error.textContent(), /Сервер не ответил/);
    assert.ok(await submit.isEnabled());
    assert.equal(await page.locator("#participant-name").inputValue(), name);
  }
  await input.fill(valid);
  await submit.click();
  await page.locator(".avatar.self").waitFor();
  assert.deepEqual(posts.at(-1), {password: valid});
  const expected = name.trim() || "Пользователь";
  assert.equal(await page.locator(".avatar.self").textContent(), expected.slice(0, 2).toUpperCase());
  assert.equal(await page.evaluate(() => localStorage.getItem("trilk-name")), expected);
}

export async function checkTools([a, b], sql, id, boardUrl) {
  for (const p of [a, b]) p.setDefaultTimeout(7500);
  await checkLogin(a, boardUrl, true, "  Алина  ");
  await checkLogin(b, boardUrl, false, "   ");
  await a.locator('.avatar[title="Пользователь"]').waitFor();
  await b.locator('.avatar[title="Алина"]').waitFor();
  console.log("PASS invitation, login retries, timeout, name and fallback shared with another participant");
  const button = name => a.getByRole("button", { name, exact: true });
  const pressed = async name => assert.equal(await button(name).getAttribute("aria-pressed"), "true", name);
  const pen = button("Перо (P)"), marker = button("Маркер (M)");
  const panel = a.locator(".drawing-options");
  await pen.click();
  await panel.waitFor();
  assert.ok(await panel.getByRole("switch", {name: "Каллиграфия"}).isVisible());
  for (const name of ["Набор пера 2", "Цвет #ef7d64", "Толщина 6"]) await button(name).click();
  await pen.click();
  await panel.waitFor({state: "detached"});
  await marker.click();
  await panel.waitFor();
  assert.equal(await panel.getByRole("switch").count(), 0);
  for (const name of ["Набор маркера 3", "Цвет #50a68d", "Толщина 16"]) await button(name).click();
  await marker.click();
  await panel.waitFor({state: "detached"});
  await button("Заливка (B)").click();
  await button("Цвет заливки #e4b749").click();
  await a.keyboard.press("m");
  await pressed("Набор маркера 3");
  await pressed("Толщина 16");
  await pressed("Цвет #50a68d");
  async function draw(y) {
    await a.mouse.move(550, y);
    await a.mouse.down();
    await a.mouse.move(740, y + 65, {steps: 10});
    await a.mouse.up();
  }
  await draw(340);
  await a.keyboard.press("p");
  await draw(520);
  const strokes = () => sql.prepare("SELECT payload FROM items WHERE room=? AND deleted=0 AND kind='stroke' ORDER BY rowid")
    .all(id).map(row => JSON.parse(row.payload)).map(s => [s.brush, s.color, s.size]);
  for (let i = 0; i < 100 && strokes().length < 2; i++) await a.waitForTimeout(50);
  assert.deepEqual(strokes(), [["highlighter", "#50a68d", 16], ["pen", "#ef7d64", 6]]);
  if (!await panel.isVisible()) await pen.click();
  await pressed("Набор пера 2");
  await pressed("Толщина 6");
  await pressed("Цвет #ef7d64");
  await button("Заливка (B)").click();
  await pressed("Цвет заливки #e4b749");
  await button("Меню доски").click();
  const insert = button("Вставить изображение");
  await insert.waitFor();
  const weight = await insert.evaluate(el => getComputedStyle(el).fontWeight);
  assert.equal(weight, await button("Экспортировать PNG").evaluate(el => getComputedStyle(el).fontWeight));
  console.log("PASS independent pen, marker, fill and saved strokes, image menu entry");
}
