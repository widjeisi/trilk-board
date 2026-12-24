import assert from "node:assert/strict";

export async function checkTriangles([page, peer]) {
  const shape = "[data-geometry-type]";
  const types = ["triangle", "triangle-isosceles", "triangle-equilateral", "triangle-right"];
  const names = ["Произвольный", "Равнобедренный", "Равносторонний", "Прямоугольный"];
  const pick = (index) =>
    page.getByRole("button", { name: names[index] + " треугольник", exact: true }).click();
  const waitCount = (tab, n) =>
    tab.waitForFunction((n) => document.querySelectorAll("[data-geometry-type]").length === n, n);
  const hint = (text) => page.locator(".construction-guide").filter({ hasText: text }).waitFor();
  const paths = (tab) =>
    tab.locator(shape).evaluateAll((nodes) =>
      nodes.map((node) => [node.dataset.geometryId, node.dataset.geometryType, node.querySelector("path")?.getAttribute("d")]).sort(),
    );
  await Promise.all([page, peer].map((tab) => tab.getByText("Всё сохранено", { exact: true }).waitFor()));
  await page.keyboard.press("g");
  const screenshot = async (label) => {
    if (process.env.TRIANGLE_PREVIEWS)
      await page.screenshot({path: process.env.TRIANGLE_PREVIEWS + "/" + label + ".png", animations: "disabled"});
  };

  for (const [i, type] of types.entries()) {
    await pick(i);
    assert.equal(await page.getByRole("button", {name: /в центр доски/i}).count(), 0);
    if (!i) await screenshot("guide");
    const x = 430 + i * 195;
    await page.mouse.move(x, 150);
    await page.mouse.down();
    await page.mouse.move(x + 135, 295, { steps: 6 });
    await page.waitForFunction(() => {
      const canvas = document.querySelector(".live-canvas");
      return canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data.some((v) => v);
    });
    assert.equal(await page.locator(shape).count(), i);
    await page.mouse.up();
    await page.locator('[data-geometry-type="' + type + '"]').waitFor({ state: "attached" });
    await waitCount(peer, i + 1);
  }
  console.log("PASS four triangle types by drag, live preview, second participant");

  await pick(0);
  await page.mouse.click(470, 560);
  await page.mouse.click(470, 560);
  await hint("Здесь уже есть вершина");
  await page.mouse.click(680, 560);
  await hint("3 из 3");
  await page.mouse.move(530, 400);
  await screenshot("third");
  await page.mouse.click(600, 560);
  await hint("Поставьте третью вершину в стороне");
  assert.equal(await page.locator(shape).count(), 4);
  await page.mouse.click(530, 400);
  await waitCount(peer, 5);
  await pick(0);
  for (const [x, y] of [[820, 560], [945, 400], [1050, 560]]) await page.touchscreen.tap(x, y);
  await waitCount(peer, 6);
  await pick(0);
  await page.mouse.click(650, 700);
  await page.keyboard.press("Escape");
  await page.mouse.move(660, 700);
  await page.mouse.down();
  await page.mouse.move(790, 700, { steps: 5 });
  await page.mouse.up();
  await waitCount(page, 7);
  await waitCount(peer, 7);
  await page.keyboard.press("Control+z");
  await waitCount(peer, 6);
  await page.keyboard.press("Control+Shift+z");
  await waitCount(peer, 7);
  console.log("PASS repeated and collinear points, three clicks, touch, Escape, horizontal drag, undo/redo");

  await page.getByRole("tab", { name: /Построения/ }).click();
  await page.getByRole("button", { name: "Медиана", exact: true }).click();
  await page.mouse.click(530, 400);
  await waitCount(peer, 8);
  assert.equal(await peer.locator('[data-geometry-type="median"]').count(), 1);
  const expected = await paths(page);
  assert.deepEqual(await paths(peer), expected);
  await page.reload();
  await waitCount(page, 8);
  assert.deepEqual(await paths(page), expected);
  console.log("PASS linked median and identical persisted paths after reload");
  await page.setViewportSize({width:390,height:760});
  await page.getByRole("button", {name: "Геометрия (G)"}).click();
  await pick(0);
  await page.locator(".geometry-panel").waitFor({state:"visible"});
  await screenshot("mobile");
  const fold = page.getByRole("button", {name: "Свернуть геометрию"});
  await fold.click();
  await page.mouse.move(110, 345);
  await page.mouse.down();
  await page.mouse.move(285, 475, { steps: 6 });
  await page.mouse.up();
  await waitCount(peer, 9);
  await page.locator(".geometry-controls").waitFor({state:"attached"});
  await screenshot("drag");
  const controls = page.locator('[data-geometry-handle="2"] circle');
  const box = await controls.boundingBox();
  const original = await paths(page);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(215, 260, {steps: 6});
  await page.mouse.up();
  assert.notDeepEqual(await paths(page), original);
  await page.getByRole("button", {name:"Геометрия (G)"}).click();
  await pick(0);
  await fold.click();
  await page.locator(".board-surface.tool-geometry").waitFor();
  for (const [x, y] of [[95, 460], [195, 255], [350, 460]]) await page.touchscreen.tap(x, y);
  await waitCount(peer, 10);
  console.log("PASS mobile menu, drawing by drag, editing a vertex and three taps");
}
