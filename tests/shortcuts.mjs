import test from "node:test";
import assert from "node:assert/strict";
import { historyShortcut, shortcutLabels } from "../lib/shortcuts.ts";
import { isPenEraser } from "../lib/contact-input.ts";

test("Windows, Apple and fallback shortcut labels", () => {
  for (const platform of ["Win32", "Windows", "", "Linux x86_64"]) {
    assert.deepEqual(shortcutLabels(platform), { undo:"Ctrl+Z", redo:"Ctrl+Y", paste:"Ctrl+V", remove:"Del" });
  }
  for (const platform of ["MacIntel", "macOS", "iPad", "iPhone"]) {
    assert.equal(shortcutLabels(platform).paste, "⌘V");
    assert.equal(shortcutLabels(platform).redo, "⇧⌘Z");
  }
});
test("history shortcuts on English and Russian keyboards, AltGr and IME", () => {
  const key = { key:"н", code:"KeyY", ctrlKey:true, metaKey:false, altKey:false, shiftKey:false, isComposing:false };
  assert.equal(historyShortcut(key), "redo");
  assert.equal(historyShortcut({...key, key:"Y", code:""}), "redo");
  assert.equal(historyShortcut({...key, key:"я", code:"KeyZ"}), "undo");
  assert.equal(historyShortcut({...key, code:"KeyZ", shiftKey:true}), "redo");
  assert.equal(historyShortcut({...key, code:"KeyZ", shiftKey:true, ctrlKey:false, metaKey:true}), "redo");
  for (const changes of [{ctrlKey:false},{altKey:true},{isComposing:true},{shiftKey:true},{metaKey:true,ctrlKey:false}])
    assert.equal(historyShortcut({...key,...changes}), undefined);
});
test("pen eraser is distinct from mouse navigation and the barrel button", () => {
  const eraser = { pointerType:"pen", button:5, buttons:32 };
  assert.ok(isPenEraser(eraser));
  assert.ok(isPenEraser({...eraser,button:-1}));
  assert.ok(!isPenEraser({...eraser,pointerType:"mouse"}));
  assert.ok(!isPenEraser({...eraser,button:2,buttons:2}));
});
