import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { surfaces, accents, paletteFor, displayColor } from "../lib/appearance.ts";

export async function checkThemes(pages, sql, id) {
  const [a, b] = pages;
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  const theme = (page) => page.locator("html").getAttribute("data-surface");
  const open = async (page) => {
    await page.locator(".appearance-trigger").click();
    await page.locator("dialog[open]").waitFor();
  };
  const close = async (page) => {
    await page.keyboard.press("Escape");
    await page.locator(".appearance-dialog").waitFor({ state: "detached" });
  };
  const saved = () => sql.prepare("SELECT revision FROM rooms WHERE id=?").get(id).revision;
  const data = () => sql.prepare("SELECT id,payload FROM items WHERE room=? ORDER BY id").all(id);
  const picture = async (page, name) => {
    if (process.env.THEME_PREVIEW_DIR) {
      await page.mouse.move(5, 80);
      await page.screenshot({
        path: join(process.env.THEME_PREVIEW_DIR, name + ".png"),
        animations: "disabled",
      });
    }
  };
  const ready = (page) => page.locator(".board-note").first().waitFor();
  const rootAccent = (page) =>
    page.evaluate(() => document.documentElement.style.getPropertyValue("--accent"));
  const ink = async (page, color, live = false) =>
    page.waitForFunction(
      ([color, live]) => {
        const canvas = document.querySelector(live ? ".live-canvas" : ".ink-canvas:not(.live-canvas)");
        const ctx = canvas.getContext("2d");
        const rgba = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
        const target = parseInt(color.slice(1), 16);
        for (let i = 0; i < rgba.length; i += 4)
          if (rgba[i + 3] > 248 && ((rgba[i] << 16) | (rgba[i + 1] << 8) | rgba[i + 2]) === target)
            return true;
        return false;
      },
      [color, live],
    );
  await Promise.all(pages.map(ready));
  const baseline = data();
  const exportHash = async (page) => {
    await page.locator(".brand").click();
    const download = page.waitForEvent("download");
    await button(page, "Экспортировать PNG").click();
    return createHash("sha256")
      .update(await readFile(await (await download).path()))
      .digest("hex");
  };
  assert.equal(baseline.length, 10);
  await Promise.all(pages.map((page) => page.setViewportSize({ width: 1800, height: 875 })));
  await open(a);
  for (const surface of surfaces) {
    await button(a, surface.name).click();
    assert.equal(await theme(a), surface.id);
    const active = a.locator(".toolbar .tool-button.active");
    assert.equal(await active.evaluate(el => getComputedStyle(el, "::before").content), "none");
    if (!surface.dark) {
      const background = await a.locator(".toolbar").evaluate(el => getComputedStyle(el).backgroundColor);
      const rgb = surface.panel.slice(1).match(/../g).map(hex => parseInt(hex, 16));
      assert.equal(background, "rgb(" + rgb.join(", ") + ")");
    }
    assert.equal(await theme(b), "light");
    for (const accent of accents) {
      await button(a, accent.name).click();
      assert.equal(await rootAccent(a), paletteFor({ surface: surface.id, accent: accent.value }).accent);
      assert.equal(await rootAccent(b), "#2d50ff");
    }
  }
  await button(a, "Фиолетовый").click();
  await ink(
    a,
    displayColor(
      "#2d50ff",
      surfaces.find((s) => s.id === "black"),
    ),
  );
  assert.equal(
    await a.locator(".board-surface").evaluate((el) => getComputedStyle(el).backgroundColor),
    "rgb(0, 0, 0)",
  );
  assert.notEqual(
    await a
      .locator(".board-note")
      .first()
      .evaluate((el) => el.style.background),
    await b
      .locator(".board-note")
      .first()
      .evaluate((el) => el.style.background),
  );
  await picture(a, "black");
  await close(a);
  await open(b);
  await button(b, "Бумага").click();
  await b.locator(".custom-accent input").fill("#0c7258");
  assert.equal(await rootAccent(b), "#0c7258");
  await picture(b, "paper");
  await b.mouse.click(15, 125);
  await b.locator(".appearance-dialog").waitFor({ state: "detached" });
  await Promise.all(pages.map((page) => page.reload()));
  await Promise.all(pages.map(ready));
  assert.deepEqual(await Promise.all(pages.map(theme)), ["black", "paper"]);
  assert.equal(await rootAccent(b), "#0c7258");
  assert.equal(await rootAccent(a), paletteFor({ surface: "black", accent: "#8248e6" }).accent);
  assert.equal(saved(), 1);
  assert.deepEqual(data(), baseline);
  console.log("PASS "+surfaces.length*accents.length+" presets, custom accent, separate tabs on reload, unchanged room and items");
  assert.equal(await exportHash(a), await exportHash(b));
  console.log("PASS identical PNG in black and paper themes");
  const draw = async (page, key, x, y, color) => {
    await page.keyboard.press(key);
    await page.waitForSelector(key === "p" ? ".tool-pen" : ".tool-rect");
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 80, y + 40, { steps: 6 });
    if (color) await ink(page, color, true);
    await page.mouse.up();
  };
  const pixels = (page) =>
    page.locator(".ink-canvas:not(.live-canvas)").evaluate((canvas) => canvas.toDataURL());
  const before = await pixels(b);
  await draw(
    a,
    "p",
    340,
    710,
    displayColor(
      "#2d50ff",
      surfaces.find((s) => s.id === "black"),
    ),
  );
  await b.waitForFunction(
    (previous) => document.querySelector(".ink-canvas:not(.live-canvas)").toDataURL() !== previous,
    before,
  );
  await draw(b, "r", 590, 700);
  await a.locator(".board-shape.rectangle").waitFor();
  assert.equal(saved(), 3);
  const changed = data().filter((o) => !baseline.some((j) => o.id === j.id));
  assert.equal(changed.length, 2);
  for (const record of changed) assert.equal(JSON.parse(record.payload).color, "#2d50ff");
  assert.deepEqual(await Promise.all(pages.map(theme)), ["black", "paper"]);
  console.log("PASS two-way edits and original document colors");
  for (const width of [1024, 900, 768, 601, 390, 320]) {
    await a.setViewportSize({ width, height: 650 });
    await open(a);
    const fits = await a.evaluate(() => {
      const panel = document.querySelector(".appearance-dialog");
      return [
        panel.scrollWidth <= panel.clientWidth,
        panel.getBoundingClientRect().left >= 0,
        document.querySelector(".share-button").getBoundingClientRect().right <= innerWidth,
      ];
    });
    assert.deepEqual(fits, [true, true, true]);
    if (width <= 390) await picture(a, "mobile-" + width);
    await close(a);
  }
  await a.locator(".brand").click();
  await a.locator(".board-menu").getByText("Оформление").click();
  await button(a, "Сбросить").click();
  assert.equal(await theme(a), "light");
  assert.equal(await rootAccent(a), "#2d50ff");
  await button(a, "Закрыть оформление").click();
  assert.equal(await theme(b), "paper");
  assert.equal(saved(), 3);
  console.log("PASS mobile panel, menu, reset and close");
}
