import assert from "node:assert/strict";
import test from "node:test";
import { runInNewContext } from "node:vm";
import {
  surfaces,
  seriesColor,
  accents,
  contrast,
  defaultAppearance,
  defaultPalette,
  parseAppearance,
  initialAppearanceScript,
  paletteFor,
  displayItem,
  displayColor,
  noteColor,
  noteColors,
} from "../lib/appearance.ts";
import { COLORS, seedItems, drawStroke } from "../lib/board.ts";

test("personal appearance accepts known surfaces and complete hex colors only", () => {
  for (const data of [
    null,
    "{",
    "[]",
    "null",
    '{"surface":"light","accent":"url(test)"}',
    '{"surface":"bad","accent":"#112233"}',
    '{"surface":"paper","accent":42}',
  ])
    assert.equal(parseAppearance(data), null);
  assert.deepEqual(parseAppearance('{"surface":"dusk","accent":"#AabbCC","ignore":1}'), {
    surface: "dusk",
    accent: "#aabbcc",
  });
  assert.equal(defaultPalette.accent, "#2d50ff");
  assert.equal(defaultPalette.surface.canvas, "#f8f8f6");
  assert.equal(paletteFor({ ...defaultAppearance, surface: "black" }).surface.canvas, "#000000");
});

test("all combinations keep button text legible, including custom white and black", () => {
  for (const surface of surfaces) {
    for (const accent of [
      ...accents.map((a) => a.value),
      "#000000",
      "#ffffff",
      "#808080",
      "#ffff00",
      "#00ff12",
    ]) {
      const p = paletteFor({ surface: surface.id, accent });
      assert.ok(contrast(p.accent, p.onAccent) >= 4.5);
      assert.ok(contrast(p.accent, surface.panel) >= 4.5);
    }
    assert.ok(contrast(surface.ink, surface.panel) >= 4.5);
    if (surface.dark) {
      for (const color of [...COLORS, "#000000", "#020304"])
        assert.ok(contrast(displayColor(color, surface), surface.canvas) >= 5.5);
      for (const color of [...noteColors, "#ffffff"])
        assert.ok(contrast(noteColor(color, surface), surface.ink) >= 4.5);
    }
  }
});

test("screen colors never mutate shared board objects or copy stroke data", () => {
  const dark = surfaces.find((s) => s.id === "black");
  const records = [
    ...seedItems(),
    ...["geometry", "fill", "arrow", "rect", "ellipse", "image"].map((kind) => ({
      kind,
      color: "#15223e",
      fill: "#000000",
    })),
  ];
  const original = structuredClone(records);
  for (const record of records) {
    Object.freeze(record);
    const painted = displayItem(record, dark);
    if (record.kind === "image") assert.equal(painted, record);
    else if (record.fill) assert.equal(painted.fill, dark.ink);
    if (record.points) assert.equal(painted.points, record.points);
    assert.equal(displayItem(record, defaultPalette.surface), record);
  }
  assert.deepEqual(records, original);
});
test("highlighter brightens dark surfaces and keeps export blending", () => {
  const item = {
    kind: "stroke",
    brush: "highlighter",
    color: "#2d50ff",
    x: 0,
    y: 0,
    size: 15,
    points: [[10, 10, 0.5]],
  };
  const ctx = { save() {}, restore() {}, beginPath() {}, translate() {}, arc() {}, fill() {} };
  drawStroke(ctx, item, 1, true);
  assert.equal(ctx.globalCompositeOperation, "screen");
  assert.equal(ctx.globalAlpha, 0.45);
  drawStroke(ctx, item);
  assert.equal(ctx.globalCompositeOperation, "multiply");
  assert.equal(ctx.globalAlpha, 0.24);
});
test("apply a saved dark background before hydration and ignore damaged settings", () => {
  const root = {
    dataset: {},
    style: {
      setProperty(key, value) {
        this[key] = value;
      },
    },
  };
  const store = (surface) => ({ getItem: () => JSON.stringify({ surface, accent: "#123456" }) });
  const window = { sessionStorage: store("black"), localStorage: store("paper") };
  const paint = () =>
    runInNewContext(initialAppearanceScript(), { document: { documentElement: root }, window });
  paint();
  assert.equal(root.dataset.tone, "dark");
  assert.equal(root.style["--canvas"], "#000000");
  window.sessionStorage = {
    getItem() {
      throw new Error("Storage unavailable");
    },
  };
  paint();
  assert.equal(root.dataset.surface, "paper");
  window.localStorage = store("not-a-theme");
  paint();
  assert.equal(root.dataset.surface, "paper");
});

test("large families of geometry mark colors stay distinct in every theme",()=>{
  for(const surface of surfaces){
    const colors=Array.from({length:320},(_,i)=>seriesColor(i,surface));
    assert.equal(new Set(colors).size,colors.length);
    assert.equal(seriesColor(0,surface),colors[0]);
    assert.ok(colors.every(color=>contrast(color,surface.canvas)>3));
  }
});
