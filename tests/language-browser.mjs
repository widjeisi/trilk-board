import assert from "node:assert/strict";

const button = (page, name) => page.getByRole("button", { name, exact: true });

async function switchDuringSignIn(page, targetLanguage, name = "") {
  const english = targetLanguage === "en";
  await page.locator("#participant-name").fill(name);
  await page.locator("#board-password").fill("123456");
  const gate = Promise.withResolvers();
  await page.route("**/api/access", async route => {
    await gate.promise;
    await route.fallback();
  }, { times: 1 });
  try {
    await Promise.all([
      page.waitForRequest(r => r.url().endsWith("/api/access") && r.method() === "POST"),
      button(page, english ? "Открыть доску" : "Open board").click(),
    ]);
    await button(page, english ? "English" : "Русский").click();
    await page.getByText(english ? "Checking password…" : "Проверяем пароль…", { exact: true }).waitFor();
  } finally {
    gate.resolve();
  }
  await page.getByText(english ? "All changes saved" : "Всё сохранено", { exact: true }).waitFor();
  const expected = name.trim() || (english ? "User" : "Пользователь");
  assert.equal(await page.evaluate(() => localStorage.getItem("trilk-name")), expected);
  assert.equal(await page.locator(".avatar.self").textContent(), expected.slice(0, 2).toUpperCase());
}

async function checkHeaderRow(page) {
  const layout = await page.locator(".topbar").evaluate(async header => {
    await document.fonts.ready;
    const box = header.getBoundingClientRect();
    const middle = box.y + box.height / 2;
    const visible = [...header.querySelectorAll("button, .header-divider, .avatar, .save-status, .realtime-badge, svg, b, span")]
      .map(el => el.getBoundingClientRect()).filter(rect => rect.width && rect.height);
    return {
      offset: Math.max(...visible.map(rect => Math.abs(rect.y + rect.height / 2 - middle))),
      overflow: header.scrollWidth - header.clientWidth,
      overlap: header.querySelector(".board-identity").getBoundingClientRect().right -
        header.querySelector(".header-actions").getBoundingClientRect().left,
    };
  });
  assert.ok(layout.offset <= 0.1 && layout.overflow === 0 && layout.overlap <= 0, JSON.stringify(layout));
}

async function checkBoardMenu(page) {
  await page.locator(".menu-trigger").click();
  const menu = page.locator(".board-menu");
  await menu.waitFor();
  for (const [width, height] of [[1680, 940], [1250, 840], [900, 680], [600, 420], [320, 540]]) {
    await page.setViewportSize({ width, height });
    await checkHeaderRow(page);
    const bounds = await menu.evaluate(el => {
      const box = el.getBoundingClientRect();
      const rail = document.querySelector(".toolbar").getBoundingClientRect();
      return {
        gap: box.left - rail.right, right: box.right, bottom: box.bottom,
        overflow: el.scrollWidth - el.clientWidth,
      };
    });
    assert.ok(bounds.gap >= 8 && bounds.right <= width - 8 && bounds.bottom <= height,
      "Board menu must stay beside the toolbar and inside the viewport: " + JSON.stringify(bounds));
    assert.equal(bounds.overflow, 0);
  }
  await page.locator(".toolbar .tool-button").first().click();
  await menu.waitFor({ state: "detached" });
  await page.locator(".board-surface.tool-select").waitFor();
  await page.setViewportSize({ width: 1250, height: 840 });
}

async function checkWritingPosition(page) {
  const bounds = await page.locator(".writing-modes").evaluate(async panel => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    const button = document.querySelector(".writing-toggle").getBoundingClientRect();
    const bar = document.querySelector(".topbar").getBoundingClientRect();
    const box = panel.getBoundingClientRect();
    return { x: box.left, expected: Math.min(button.left, innerWidth - box.width - 10),
      top: box.top, bar: bar.bottom, bottom: box.bottom, right: box.right };
  });
  const { width, height } = page.viewportSize();
  assert.ok(Math.abs(bounds.x - bounds.expected) <= 1, "Writing modes must follow its button: " + JSON.stringify(bounds));
  assert.ok(bounds.top >= bounds.bar && bounds.bottom <= height && bounds.x >= 9 && bounds.right <= width - 9);
}

export async function checkLanguage([page, peer], db, id) {
  const title = page.locator(".board-title span");
  const password = page.locator("#board-password");
  const name = page.locator("#participant-name");
  const saved = () => page.getByText("All changes saved", { exact: true }).waitFor();
  const state = () => db.prepare("SELECT title,revision,generation FROM rooms WHERE id=?").get(id);

  await button(page, "Open board").waitFor();
  await button(peer, "Open board").waitFor();
  assert.equal(await page.locator(".access-brand b").textContent(), "Trilk");
  const links = page.locator(".legal-links");
  assert.equal(await links.getByRole("link", { name: "AGPL-3.0" }).getAttribute("href"), "/LICENSE.txt");
  assert.equal(await links.getByRole("link", { name: "Third-party licenses" }).getAttribute("href"), "/THIRD_PARTY_NOTICES.txt");
  const repository = "https://github.com/widjeisi/trilk-board";
  assert.equal(await links.getByRole("link", { name: "Source code" }).getAttribute("href"), repository);
  assert.equal(await links.getByRole("link").count(), 3);
  await page.setViewportSize({width: 320, height: 568});
  await name.fill("Перо");
  await password.fill("incorrect");
  await button(page, "Open board").click();
  await page.getByText("Incorrect password. Try again.").waitFor();
  await button(page, "Русский").click();
  await page.getByText("Неверный пароль. Попробуйте ещё раз.").waitFor();
  assert.equal(await name.inputValue(), "Перо");
  assert.equal(await password.inputValue(), "incorrect");
  assert.equal(await page.locator("html").getAttribute("lang"), "ru");
  assert.equal(await page.title(), "Trilk");
  assert.equal(await page.locator(".access-brand b").textContent(), "Trilk");
  assert.equal(await button(peer, "Open board").isVisible(), true);
  assert.ok(await page.locator(".access-page").evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.reload();
  await button(page, "Открыть доску").waitFor();
  await page.setViewportSize({width: 1250, height: 840});
  await switchDuringSignIn(page, "en", "Перо");
  assert.equal(await page.locator(".brand b").textContent(), "Trilk");
  assert.equal(await title.textContent(), "Тест браузера");
  await checkBoardMenu(page);
  const before = state();
  await button(page, "Settings").click();
  const limit = page.locator("#ink-limit");
  await page.setViewportSize({ width: 360, height: 640 });
  const dialog = page.getByRole("dialog");
  assert.ok(await dialog.evaluate(el => el.scrollWidth <= el.clientWidth));
  await page.setViewportSize({ width: 1250, height: 840 });
  await limit.press("ArrowRight");
  const value = await limit.inputValue();
  await button(page, "Русский").click();
  await button(page, "Сохранить лимит").waitFor();
  assert.equal(await dialog.getByRole("link", { name: "Исходный код" }).getAttribute("href"), repository);
  assert.equal(await dialog.locator(".legal-links a").count(), 3);
  await dialog.getByRole("link", { name: "Сторонние лицензии" }).waitFor();
  assert.equal(await limit.inputValue(), value);
  await button(page, "English").click();
  await button(page, "Close").click();
  assert.deepEqual(state(), before);
  assert.equal(await page.locator(".avatar.self").textContent(), "ПЕ");
  assert.equal(await page.title(), "Trilk");
  await button(page, "Writing modes").click();
  const modes = page.locator(".writing-modes");
  const modeNames = () => modes.getByRole("switch").evaluateAll(switches => switches.map(el => el.getAttribute("aria-label")));
  assert.deepEqual(await modeNames(), ["Shape correction", "Calligraphy"]);
  await checkWritingPosition(page);
  for (const width of [900, 375, 320, 1250]) {
    await page.setViewportSize({ width, height: width < 400 ? 540 : 840 });
    await checkWritingPosition(page);
  }
  await modes.getByRole("switch", {name:"Shape correction"}).click();
  await button(page, "Collapse writing modes").click();
  await button(page, "Settings").click();
  await button(page, "Русский").click();
  await button(page, "Готово").click();
  await checkHeaderRow(page);
  await button(page, "Режимы письма").click();
  assert.deepEqual(await modeNames(), ["Ровные фигуры", "Каллиграфия"]);
  await checkWritingPosition(page);
  assert.equal(await modes.getByRole("switch", {name:"Ровные фигуры"}).getAttribute("aria-checked"), "true");
  await button(page, "Свернуть режимы письма").click();
  await button(page, "Настройки").click();
  await button(page, "English").click();
  await button(page, "Done").click();
  await button(page, "Writing modes").click();
  const shapes = modes.getByRole("switch", {name:"Shape correction"});
  assert.equal(await shapes.getAttribute("aria-checked"), "true");
  await shapes.click();
  await button(page, "Collapse writing modes").click();
  await button(page, "Geometry (G)").click();
  await page.getByRole("tab", {name:"Constructions"}).click();
  await button(page, "Median").click();
  await page.getByText(/Click a vertex to draw a median/).waitFor();
  await page.keyboard.press("Escape");
  await button(page, "Board menu").click();
  await button(page, "Insert image").waitFor();
  assert.equal(await page.locator(".board-menu").getByRole("button", {name:/clipboard/i}).count(), 0);
  await button(page, "New board").click();
  await page.waitForURL(url => url.searchParams.get("board") !== id);
  await saved();
  assert.equal(await title.textContent(), "New board");
  const notes = page.locator(".board-note");
  await notes.filter({hasText:"Start with an idea"}).waitFor();
  const contents = await notes.allTextContents();
  assert.equal(contents.length, 3);
  await button(page, "Settings").click();
  await button(page, "Русский").click();
  await button(page, "Готово").click();
  assert.deepEqual(await notes.allTextContents(), contents);
  assert.equal(await title.textContent(), "New board");
  await page.reload();
  await page.getByText("Всё сохранено", {exact:true}).waitFor();
  assert.deepEqual(await notes.allTextContents(), contents);
  await switchDuringSignIn(peer, "ru", "   ");
  await button(peer, "Меню доски").click();
  await button(peer, "Закрыть доступ на устройстве").click();
  await button(peer, "Открыть доску").waitFor();
  await switchDuringSignIn(peer, "en");
  assert.equal(await page.locator("html").getAttribute("lang"), "ru");
  console.log("PASS switching languages during sign-in with empty and entered names");
  console.log("PASS language selection, sign-in, persistence, local settings, geometry and shared board content");
}
