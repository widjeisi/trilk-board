import assert from "node:assert/strict";
import { join } from "node:path";

export async function checkMarks([page, peer], sql, id) {
  const button = (name, tab = page) => tab.getByRole("button", { name, exact: true });
  const click = async (name) => button(name).click();
  const wait = (tab, count) => tab.waitForFunction(
    (n) => document.querySelectorAll("[data-geometry-type]").length === n, count,
  );
  const screenshot = async (name) => {
    if (!process.env.TRIANGLE_PREVIEWS) return;
    await page.mouse.move(4, 100);
    await page.screenshot({path:join(process.env.TRIANGLE_PREVIEWS, name+".png"),animations:"disabled"});
  };
  const hints = (tab) => tab.getByRole("switch", {name:"Подсказки по построениям"});
  const revision = () => sql.prepare("SELECT revision FROM rooms WHERE id=?").get(id).revision;
  const guide = page.locator(".construction-guide");
  const panel = page.locator(".geometry-panel");
  await Promise.all([page, peer].map(tab => tab.getByText("Всё сохранено", {exact:true}).waitFor()));
  await page.keyboard.press("g");
  const triangles = [[410, 635], [680, 905], [950, 1175]];
  for (const [left, right] of triangles) {
    await click("Произвольный треугольник");
    for (const x of [[left,455],[right,455],[left+80,230]]) await page.mouse.click(...x);
  }
  await wait(peer, 3);
  await page.getByRole("tab",{name:/Построения/}).click();
  for (const [index, title] of ["Биссектриса треугольника", "Медиана", "Высота"].entries()) {
    await click(title);
    await guide.waitFor();
    assert.equal(await panel.locator(".geometry-hint, .geometry-explainer").count(),0);
    await page.mouse.click(triangles[index][0]+80,230);
    await wait(peer, index+4);
    assert.ok(await panel.isVisible());
  }
  for(const tab of [page,peer]){
    assert.equal(await tab.locator('[data-mark="arc"]').count(),2);
    assert.equal(await tab.locator('[data-geometry-type="median"] [data-mark="tick"]').count(),2);
    assert.equal(await tab.locator('[data-mark="right"]').count(),1);
  }
  await page.mouse.click(610,610);
  await screenshot("marks");
  const before = revision();
  await click("Серединный перпендикуляр");
  await guide.waitFor();
  await click("Настройки");
  await screenshot("settings");
  await hints(page).uncheck();
  await click("Готово");
  assert.equal(await guide.count(),0);
  assert.ok(await panel.isVisible());
  await button("Настройки", peer).click();
  assert.ok(await hints(peer).isChecked());
  await button("Готово",peer).click();
  assert.equal(revision(),before);
  await page.reload();
  await wait(page,6);
  await page.keyboard.press("g");
  assert.equal(await guide.count(),0);
  await click("Произвольный треугольник");
  assert.equal(await panel.getByRole("button", {name: /в центр доски/i}).count(), 0);
  assert.ok(await panel.getByRole("switch", {name: "Ровные фигуры"}).isVisible());
  await page.getByRole("tab",{name:/Построения/}).click();
  await click("Серединный перпендикуляр");
  assert.equal(await guide.count(),0);
  // Reopening a room fits its contents, so use the visible base of the second triangle.
  const second = await page.locator('[data-geometry-type="triangle"] path').nth(1).boundingBox();
  await page.mouse.click(second.x + second.width * 0.3, second.y + second.height);
  await wait(peer,7);
  for (const tab of [page,peer]) {
    const axis=tab.locator('[data-geometry-type="perp-bisector"]');
    assert.equal(await axis.locator('[data-mark="right"]').count(),1);
    assert.equal(await axis.locator('[data-mark="tick"]').count(),2);
  }
  assert.equal(revision(),before+1);
  await page.setViewportSize({width:390,height:760});
  await click("Медиана");
  assert.ok(await panel.isVisible());
  const checkSidebar = async (width, height) => {
    await page.setViewportSize({ width, height });
    const layout = await panel.evaluate((node) => {
      const body = node.querySelector(".geometry-body");
      const box = node.getBoundingClientRect();
      return {
        left: box.left, right: box.right, top: box.top, bottom: box.bottom,
        stacked: getComputedStyle(node.querySelector(".geometry-grid")).display === "grid",
        vertical: body.scrollHeight > body.clientHeight && body.clientHeight > 0,
        fits: body.scrollWidth <= body.clientWidth + 1,
      };
    });
    assert.ok(layout.left < 100 && layout.right <= Math.min(380, width), JSON.stringify(layout));
    assert.ok(layout.top < height / 2 && layout.bottom <= height, JSON.stringify(layout));
    assert.ok(layout.stacked && layout.vertical && layout.fits, JSON.stringify(layout));
  };
  await checkSidebar(570, 780);
  await screenshot("sidebar");
  await checkSidebar(820, 720);
  await checkSidebar(390, 760);
  await screenshot("mobile-menu");
  await click("Настройки");
  await hints(page).check();
  await screenshot("mobile-settings");
  await click("Готово");
  assert.ok(await guide.isVisible());
  assert.ok(await panel.isVisible());
  for (const width of [320, 390, 570, 601, 820, 860]) {
    await checkSidebar(width, 760);
    const menu = await panel.boundingBox(), hint = await guide.boundingBox();
    assert.ok(menu.y >= hint.y + hint.height || menu.x + menu.width <= hint.x, "Guide overlaps at " + width);
  }
  console.log("PASS automatic symbols, per-participant settings, persistent vertical sidebar, guide positioning");
}
