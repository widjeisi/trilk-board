import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

const ready = (p) => p.getByText("Всё сохранено", { exact: true }).waitFor();
const button = (p, name) => p.getByRole("button", { name, exact: true });
const loaded = (p, count) =>
  p.waitForFunction((n) => {
    const images = [...document.querySelectorAll(".board-image")];
    return images.length === n && images.every((i) => i.complete && i.naturalWidth > 0);
  }, count);

async function raster(page, width, height, mimeType = "image/png") {
  const bytes = await page.evaluate(
    ([w, h, type]) => {
      const canvas = document.createElement("canvas");
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#d91173";
      ctx.fillRect(0, 0, w / 2, h);
      ctx.fillStyle = "#107742";
      ctx.fillRect(w / 2, 0, w / 2, h);
      return canvas.toDataURL(type).split(",")[1];
    },
    [width, height, mimeType],
  );
  return { name: "Тест 🎨." + mimeType.slice(6), mimeType, buffer: Buffer.from(bytes, "base64") };
}

async function inspectExport(page) {
  const exportFile = page.waitForEvent("download");
  await button(page, "Меню доски").click();
  await button(page, "Экспортировать PNG").click();
  const png = await readFile(await (await exportFile).path());
  const pixels = await page.evaluate(async (bytes) => {
    const data = Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0));
    const bitmap = await createImageBitmap(new Blob([data], { type: "image/png" }));
    const ctx = new OffscreenCanvas(bitmap.width, bitmap.height).getContext("2d");
    ctx.drawImage(bitmap, 0, 0);
    const sample = (x) => [...ctx.getImageData(x, bitmap.height / 2, 1, 1).data];
    return [sample(bitmap.width / 2 - 30), sample(bitmap.width / 2 + 30), sample(3)];
  }, png.toString("base64"));
  assert.deepEqual(pixels, [
    [217, 17, 115, 255],
    [16, 119, 66, 255],
    [245, 247, 252, 255],
  ]);
}

export async function check([author, peer], db, id) {
  await Promise.all([ready(author), ready(peer)]);
  const upload = (files) => author.locator(".image-file-input").setInputFiles(files);
  const assets = () => db.prepare("SELECT mime,width,height FROM assets WHERE room=? AND pending=0").all(id);
  const png = await raster(author, 200, 120);
  for (const [buffer, message] of [
    [Buffer.from("not a picture"), "Выберите изображение PNG, JPEG или WebP"],
    [png.buffer.subarray(0, 24), "Не удалось открыть изображение"],
  ]) {
    await upload({ ...png, buffer });
    await author.getByText(message, { exact: true }).first().waitFor();
    assert.equal(assets().length, 0);
  }
  const pickImages = async (files) => {
    await button(author, "Меню доски").click();
    const menu = author.locator(".board-menu");
    await menu.waitFor();
    assert.equal(await menu.getByRole("button", { name: /буфер/i }).count(), 0);
    const [picker] = await Promise.all([
      author.waitForEvent("filechooser"),
      menu.getByRole("button", { name: "Вставить изображение", exact: true }).click(),
    ]);
    assert.ok(picker.isMultiple());
    await menu.waitFor({ state: "detached" });
    await picker.setFiles(files);
  };
  const many = Array.from({ length: 21 }, (_, i) => ({ ...png, name: i + 1 + ".png" }));
  await pickImages(many);
  await author.getByText("Выберите не больше 20 изображений за один раз.", { exact: true }).waitFor();
  assert.equal(assets().length, 0);
  await pickImages(png);
  await loaded(peer, 1);
  await ready(author);
  await inspectExport(peer);
  const picture = (p) => p.getByRole("img", { name: png.name });
  const bounds = await picture(author).boundingBox();
  assert.equal(bounds.width, 200);
  assert.equal(bounds.height, 120);
  const x = bounds.x + bounds.width,
    y = bounds.y + bounds.height;
  await author.mouse.move(x, y);
  await author.mouse.down();
  await author.mouse.move(x + 100, y + 60, { steps: 8 });
  await author.mouse.up();
  const width = (w) =>
    peer.waitForFunction((n) => document.querySelector(".board-image")?.offsetWidth === n, w);
  await width(300);
  const enlarged = await picture(peer).boundingBox();
  assert.equal(enlarged.height, 180);
  await button(author, "Отменить").click();
  await width(200);
  await button(author, "Отменить").click();
  await loaded(peer, 0);
  await button(author, "Повторить").click();
  await width(200);
  await button(author, "Повторить").click();
  await width(300);
  assert.equal(assets().length, 1);
  await peer.reload();
  await loaded(peer, 1);
  await inspectExport(peer);
  console.log("PASS invalid input, upload, resize, history, reload and actual PNG pixels");
  await pickImages([
    await raster(author, 4500, 225, "image/jpeg"),
    await raster(author, 75, 45, "image/webp"),
  ]);
  await loaded(peer, 3);
  await ready(author);
  assert.deepEqual(
    assets()
      .map((a) => [a.mime, a.width, a.height])
      .sort(),
    [
      ["image/jpeg", 4096, 205],
      ["image/png", 200, 120],
      ["image/webp", 75, 45],
    ],
  );
  await upload([await raster(author, 4096, 1), await raster(author, 1, 4096)]);
  await loaded(peer, 5);
  await ready(author);
  assert.equal(assets().length, 5);
  assert.equal(
    await peer
      .locator(".board-image")
      .evaluateAll((images) => images.every((i) => i.width >= 1 && i.height >= 1)),
    true,
  );
  console.log("PASS parallel JPEG/WebP, downscaling and one-pixel strips");
  // Use synthetic events so the test never reads or writes the system clipboard.
  for (const [type, count] of [
    ["paste", 6],
    ["drop", 7],
  ]) {
    await author.locator(".board-surface").evaluate(
      (surface, [type, bytes]) => {
        const transfer = new DataTransfer();
        transfer.items.add(
          new File([Uint8Array.from(atob(bytes), (c) => c.charCodeAt(0))], type + ".png", {
            type: "image/png",
          }),
        );
        const options = { bubbles: true, cancelable: true };
        surface.dispatchEvent(
          type === "paste"
            ? new ClipboardEvent("paste", { ...options, clipboardData: transfer })
            : new DragEvent("drop", { ...options, dataTransfer: transfer, clientX: 240, clientY: 250 }),
        );
      },
      [type, png.buffer.toString("base64")],
    );
    await loaded(peer, count);
    await ready(author);
  }
  await pickImages(many.slice(0, 20));
  await loaded(peer, 27);
  await ready(author);
  assert.equal(assets().length, 27);
  await pickImages([png, { ...png, name: "broken.png", buffer: Buffer.from("not a picture") }]);
  await loaded(peer, 28);
  await ready(author);
  await author.locator(".toast").filter({ hasText: "broken.png" }).waitFor();
  assert.equal(assets().length, 28);
  console.log("PASS picker, paste, drag-and-drop, mixed batch, batch boundary and oversize rejection");
}
