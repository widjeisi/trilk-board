import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { english } from "../lib/english.ts";

test("English catalog covers literal UI labels and errors", () => {
  const missing = new Set();
  const checked = new Set();
  function check(node) {
    if (!node) return;
    if (ts.isConditionalExpression(node)) {
      check(node.whenTrue);
      check(node.whenFalse);
    } else if (ts.isStringLiteralLike(node) && /[а-яё]/i.test(node.text)) {
      checked.add(node.text);
      if (!english(node.text).trim() || english(node.text) === node.text) missing.add(node.text);
    }
  }

  // Only inspect interface strings. Board content and participant names are not translated.
  function visit(node) {
    if ((ts.isCallExpression(node) || ts.isNewExpression(node)) && ts.isIdentifier(node.expression)) {
      if (["t", "english", "Error"].includes(node.expression.text)) check(node.arguments?.[0]);
    }
    if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === "label") {
      check(node.initializer);
    }
    ts.forEachChild(node, visit);
  }

  const root = fileURLToPath(new URL("../", import.meta.url));
  for (const file of globSync("{app,lib,worker}/**/*.{ts,tsx}", { cwd: root })) {
    const code = readFileSync(join(root, file), "utf8");
    visit(ts.createSourceFile(file, code, ts.ScriptTarget.Latest));
  }
  assert.ok(checked.size, "No translatable strings found");
  assert.deepEqual([...missing].sort(), []);
});
