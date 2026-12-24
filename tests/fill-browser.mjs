import assert from "node:assert/strict";
import { insidePaths } from "../lib/fill.ts";

export async function checkFill([page, peer], sql, id) {
  const button = name => page.getByRole("button", { name, exact: true }).click();
  const press = key => page.keyboard.press(key);
  const mark = (x, y) => page.mouse.click(x, y);
  const saved = tab => tab.getByText("Всё сохранено", { exact: true }).waitFor();
  const count = (tab, n) => tab.waitForFunction(n => document.querySelectorAll("[data-fill-id]").length === n, n);
  const colors = (x, y) => sql.prepare("SELECT payload FROM items WHERE room=? AND kind='fill' AND deleted=0")
    .all(id).map(row => JSON.parse(row.payload))
    .filter(i => insidePaths(i.paths, x - i.x, y - i.y)).map(i => [i.color, i.fillOpacity]);
  const revision = () => sql.prepare("SELECT revision FROM rooms WHERE id=?").get(id).revision;
  const triangle = '[data-geometry-type="triangle"] > path';
  const blue = "#2d50ff", red = "#ef7d64", green = "#50a68d";
  const fill = async (color, opacity, x, y) => {
    await press("b");
    await button("Цвет заливки " + color);
    await button("Непрозрачность " + opacity + "%");
    await mark(x, y);
    await saved(page);
  };
  await Promise.all([page, peer].map(saved));
  await press("g");
  await button("Произвольный треугольник");
  for (const [x, y] of [[430,640],[1030,640],[730,170]]) await mark(x,y);
  await peer.locator(triangle).waitFor({state:"attached"});
  const altitude = async () => {
    await press("g");
    await page.getByRole("tab", {name:/Построения/}).click();
    await button("Высота");
    await mark(730,170);
    await peer.locator('[data-geometry-type="altitude"] [data-mark="right"]').waitFor({state:"attached"});
  };
  await altitude();
  await button("Заливка (B)");
  await button("Цвет заливки "+blue);
  await button("Непрозрачность 25%");
  await button("Заливка (B)");
  assert.equal(await page.locator(".fill-options").count(),0);
  await mark(640,520);
  await saved(page);
  await count(peer,1);
  assert.deepEqual(colors(640,520),[[blue,.25]]);
  assert.deepEqual(colors(840,520),[]);
  assert.equal(await peer.locator(triangle).getAttribute("fill"),"none");
  if (process.env.FILL_PREVIEWS)
    await page.screenshot({path:process.env.FILL_PREVIEWS+"/half.png",animations:"disabled"});
  await fill(red,100,840,520);
  await count(peer,2);
  assert.deepEqual(colors(735,635),[[red,1]],"right-angle mark cannot enclose a hole");
  await fill(green,50,640,520);
  await peer.locator('[data-fill-id] path[fill="'+green+'"]').waitFor({state:"attached"});
  await count(peer,2);
  assert.deepEqual(colors(640,520),[[green,.5]]);
  assert.deepEqual(colors(840,520),[[red,1]]);
  console.log("PASS independent colors, opacity, no overlapping fills, right-angle marker, peer sync");

  // Return to the plain triangle, paint it, then draw the divider afterwards.
  for (const n of [2,1,0,0]) {
    const before = revision();
    await press("Control+z");
    await saved(page);
    assert.equal(revision(),before+1);
    await count(peer,n);
  }
  await peer.locator('[data-geometry-type="altitude"]').waitFor({state:"detached"});
  await fill(blue,25,640,520);
  assert.equal(await page.locator(triangle).getAttribute("fill"),blue);
  await altitude();
  const before = revision();
  await fill(red,50,840,520);
  await count(peer,2);
  assert.equal(revision(),before+1,"the original paint and both pieces change together");
  assert.deepEqual(colors(640,520),[[blue,.25]]);
  assert.deepEqual(colors(840,520),[[red,.5]]);
  assert.equal(await peer.locator(triangle).getAttribute("fill"),"none");
  await press("Control+z");
  await count(peer,0);
  assert.equal(await peer.locator(triangle).getAttribute("fill"),blue);
  await press("Control+Shift+z");
  await count(peer,2);
  const drag = async (x,y,x2,y2) => {
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x2,y2,{steps:10});
    await page.mouse.up();
    await saved(page);
  };
  await press("g");
  await page.getByRole("tab", {name:/Фигуры/}).click();
  await button("Окружность");
  await drag(1080,250,1180,250);
  await press("g");
  await page.getByRole("tab", {name:/Построения/}).click();
  await button("Диаметр");
  await mark(1080,250);
  await mark(1180,250);
  await peer.locator('[data-geometry-type="diameter"]').waitFor({state:"attached"});
  await fill(blue,25,1080,205);
  await count(peer,3);
  assert.deepEqual(colors(1080,200),[[blue,.25]]);
  assert.deepEqual(colors(1080,295),[]);
  await fill(green,50,1060,195);
  assert.deepEqual(colors(1080,200),[[green,.5]]);
  assert.deepEqual(colors(1080,295),[]);
  await count(peer,3);
  await fill(red,100,1070,290);
  assert.deepEqual(colors(1080,295),[[red,1]]);
  await count(peer,4);
  console.log("PASS diameter splits a circle, no label holes or color buildup");

  await press("r");
  await drag(460,220,610,390);
  await press("p");
  await drag(530,210,530,400);
  await fill(red,25,495,310);
  assert.deepEqual(colors(490,300),[[red,.25]]);
  assert.deepEqual(colors(560,300),[]);
  await count(peer,5);
  console.log("PASS ink stroke across a rectangle");
  // Paint an inner figure on an opaque background. It should replace the
  // color only inside the inner contour, even though paints render below lines.
  await press("r");
  await drag(1050,420,1210,570);
  await fill(blue,100,1095,480);
  await press("o");
  await drag(1065,435,1145,515);
  await fill(green,50,1095,480);
  assert.deepEqual(colors(1095,480),[[green,.5]]);
  assert.deepEqual(colors(1060,480),[[blue,1]]);
  console.log("PASS nested contours on an opaque background");
  await saved(page);
  const total = await page.locator("[data-fill-id]").count();
  await count(peer,total);
  await page.reload();
  await count(page,total);
  const paths = tab => tab.locator("[data-fill-id] path").evaluateAll(nodes =>
    nodes.map(n => [n.getAttribute("d"),n.getAttribute("fill"),n.getAttribute("fill-opacity")]).sort());
  assert.deepEqual(await paths(page),await paths(peer));
  console.log("PASS prepainted triangle, atomic split, undo/redo and persistence after reload");
}
