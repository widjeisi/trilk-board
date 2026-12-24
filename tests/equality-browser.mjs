import assert from "node:assert/strict";
import { join } from "node:path";

export async function checkEquality([page, peer]) {
  const click = name => page.getByRole("button", { name, exact: true }).click();
  const wait = (tab, count) => tab.waitForFunction(
    n => document.querySelectorAll("[data-geometry-type]").length === n, count,
  );
  const signs = tab => tab.locator("[data-mark]").evaluateAll(nodes =>
    nodes.map(n => [n.closest("svg").dataset.geometryId, n.dataset.mark, n.getAttribute("points")]).sort());
  await Promise.all([page, peer].map(tab => tab.getByText("Всё сохранено", {exact:true}).waitFor()));
  await page.keyboard.press("g");
  const triangles = [395, 830].map(x => [[x,570],[x+360,570],[x+135,255]]);
  for (const vertices of triangles) {
    await click("Произвольный треугольник");
    for (const vertex of vertices) await page.mouse.click(...vertex);
  }
  await wait(peer, 2);
  await page.getByRole("tab",{name:/Построения/}).click();
  let count = 2;
  for (const [i, title] of ["Биссектриса треугольника","Медиана"].entries()) {
    for (const index of [0,2,1]) {
      await click(title);
      await page.mouse.click(...triangles[i][index]);
      await wait(peer, ++count);
    }
  }
  const expected = await signs(page);
  assert.deepEqual(await signs(peer), expected);
  const marks = await peer.locator('[data-geometry-type="median"]').evaluateAll(nodes =>
    nodes.map(node => [...node.querySelectorAll('[data-mark="tick"]')].map(p => p.points.length)));
  assert.deepEqual(marks.map(([a,b]) => {assert.equal(a,b); return a;}).sort((a,b)=>a-b), [2,9,25]);
  assert.equal(await peer.locator('[data-mark="arc"]').count(), 6);

  const arcColors = tab=>tab.locator('[data-geometry-type="triangle-bisector"]').evaluateAll(nodes =>
    nodes.map(node => [...node.querySelectorAll('[data-mark="arc"]')].map(a=>a.getAttribute("stroke"))).sort());
  const colors=await arcColors(page);
  assert.equal(new Set(colors.map(([a,b])=>{assert.ok(a);assert.equal(a,b);return a;})).size,3);
  assert.deepEqual(await arcColors(peer),colors);
  const tickColors = tab=>tab.locator('[data-geometry-type="median"]').evaluateAll(nodes =>
    nodes.map(node => [...node.querySelectorAll('[data-mark="tick"]')].map(a=>a.getAttribute("stroke"))).sort());
  const ticks=await tickColors(page);
  assert.equal(new Set(ticks.map(([a,b])=>{assert.ok(a);assert.equal(a,b);return a;})).size,3);
  assert.equal(new Set([...ticks.flat(),...colors.flat()]).size,6);
  assert.deepEqual(await tickColors(peer),ticks);
  await page.mouse.move(4,100);
  if (process.env.TRIANGLE_PREVIEWS) {
    await peer.screenshot({path:join(process.env.TRIANGLE_PREVIEWS,"pairs.png"),animations:"disabled"});
  }
  const download = peer.waitForEvent("download");
  await peer.getByRole("button",{name:"Меню доски"}).click();
  await peer.getByRole("button",{name:"Экспортировать PNG"}).click();
  const png = await download;
  assert.ok(png.suggestedFilename().endsWith(".png"));
  if (process.env.TRIANGLE_PREVIEWS)
    await png.saveAs(join(process.env.TRIANGLE_PREVIEWS, "pairs-export.png"));
  await page.keyboard.press("Control+z");
  await wait(peer, 7);
  await page.keyboard.press("Control+Shift+z");
  await wait(peer, 8);
  assert.deepEqual(await signs(peer), expected);
  await page.reload();
  await wait(page, 8);
  assert.deepEqual(await signs(page), expected);
  assert.deepEqual(await tickColors(page),ticks);
  assert.deepEqual(await arcColors(page),colors);
  console.log("PASS three bisectors and medians, matching participants, PNG, undo, redo and reload");
}
