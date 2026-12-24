import { usesCalligraphy, inverseNibPoint, CALLIGRAPHY_NIB } from "./calligraphy.ts";
import { formulaCommands } from "./math-expression.ts";
import type { BoardItem } from "./board";
type Command = { op: "M" | "L" | "Q" | "C"; v: number[] };
type Glyph = { width: number; commands: Command[] };
const glyphs: Record<string, Glyph> = {};
function add(letter: string, width: number, path: string) {
  const tokens = path.match(/[MLQC]|-?\d+(?:\.\d+)?/g) || [],
    commands: Command[] = [];
  for (let i = 0; i < tokens.length; ) {
    const op = tokens[i++] as Command["op"],
      count = op === "C" ? 6 : op === "Q" ? 4 : 2;
    commands.push({ op, v: tokens.slice(i, i + count).map(Number) });
    i += count;
  }
  glyphs[letter] = { width, commands };
}
// Geometric monoline lettering: stroke width is the original pen width.
const upper: Record<string, string> = {
  A: "M0 14L5 0L10 14M2 9L8 9",
  B: "M0 14L0 0L5 0Q10 0 10 3.5Q10 7 5 7L0 7M5 7Q11 7 11 10.5Q11 14 5 14L0 14",
  C: "M10 2Q8 0 5 0Q0 0 0 7Q0 14 5 14Q8 14 10 12",
  D: "M0 14L0 0L4 0Q11 0 11 7Q11 14 4 14L0 14",
  E: "M10 0L0 0L0 14L10 14M0 7L8 7",
  F: "M0 14L0 0L10 0M0 7L8 7",
  G: "M10 2Q8 0 5 0Q0 0 0 7Q0 14 5 14Q8 14 10 12L10 8L6 8",
  H: "M0 0L0 14M10 0L10 14M0 7L10 7",
  I: "M0 0L6 0M3 0L3 14M0 14L6 14",
  J: "M9 0L9 10Q9 14 5 14Q0 14 0 10",
  K: "M0 0L0 14M10 0L0 8L10 14",
  L: "M0 0L0 14L10 14",
  M: "M0 14L0 0L6 8L12 0L12 14",
  N: "M0 14L0 0L10 14L10 0",
  O: "M5 0Q0 0 0 7Q0 14 5 14Q10 14 10 7Q10 0 5 0",
  P: "M0 14L0 0L5 0Q10 0 10 4Q10 8 5 8L0 8",
  Q: "M5 0Q0 0 0 7Q0 14 5 14Q10 14 10 7Q10 0 5 0M6 10L11 16",
  R: "M0 14L0 0L5 0Q10 0 10 4Q10 8 5 8L0 8M5 8L11 14",
  S: "M10 2Q8 0 5 0Q0 0 0 3.5Q0 6 5 7Q10 8 10 10.5Q10 14 5 14Q2 14 0 12",
  T: "M0 0L12 0M6 0L6 14",
  U: "M0 0L0 9Q0 14 5 14Q10 14 10 9L10 0",
  V: "M0 0L5 14L10 0",
  W: "M0 0L3 14L7 5L11 14L14 0",
  X: "M0 0L10 14M10 0L0 14",
  Y: "M0 0L6 7L12 0M6 7L6 14",
  Z: "M0 0L10 0L0 14L10 14",
};
for (const [letter, path] of Object.entries(upper))
  add(
    letter,
    letter === "I"
      ? 6
      : letter === "M"
        ? 12
        : letter === "W"
          ? 14
          : letter === "T" || letter === "Y"
            ? 12
            : 11,
    path,
  );
const lower: Record<string, string> = {
  a: "M8 5Q6 4 4 4Q0 4 0 9Q0 14 4 14Q6 14 8 12M8 4L8 14",
  b: "M0 0L0 14M0 6Q3 4 5 4Q9 4 9 9Q9 14 5 14Q3 14 0 12",
  c: "M8 5Q6 4 4 4Q0 4 0 9Q0 14 4 14Q6 14 8 13",
  d: "M8 0L8 14M8 6Q5 4 4 4Q0 4 0 9Q0 14 4 14Q6 14 8 12",
  e: "M0 9L8 9Q8 4 4 4Q0 4 0 9Q0 14 4 14Q7 14 8 12",
  f: "M2 14L2 3Q2 0 6 0M0 5L6 5",
  g: "M8 4L8 14Q8 18 4 18Q1 18 0 17M8 6Q5 4 4 4Q0 4 0 9Q0 14 4 14Q6 14 8 12",
  h: "M0 0L0 14M0 7Q2 4 5 4Q8 4 8 8L8 14",
  i: "M1 4L1 14M1 0L1 0.05",
  j: "M4 4L4 14Q4 18 0 18M4 0L4 0.05",
  k: "M0 0L0 14M8 4L0 10L8 14",
  l: "M1 0L1 14",
  m: "M0 14L0 4M0 7Q2 4 4 4Q6 4 6 8L6 14M6 7Q8 4 10 4Q12 4 12 8L12 14",
  n: "M0 14L0 4M0 7Q3 4 5 4Q8 4 8 8L8 14",
  o: "M4 4Q0 4 0 9Q0 14 4 14Q8 14 8 9Q8 4 4 4",
  p: "M0 18L0 4M0 6Q3 4 5 4Q9 4 9 9Q9 14 5 14Q3 14 0 12",
  q: "M8 18L8 4M8 6Q5 4 4 4Q0 4 0 9Q0 14 4 14Q6 14 8 12",
  r: "M0 14L0 4M0 8Q2 4 6 4",
  s: "M8 5Q6 4 4 4Q0 4 0 6.5Q0 9 4 9Q8 9 8 11.5Q8 14 4 14Q2 14 0 13",
  t: "M3 1L3 11Q3 14 7 14M0 5L7 5",
  u: "M0 4L0 10Q0 14 4 14Q6 14 8 11M8 4L8 14",
  v: "M0 4L4 14L8 4",
  w: "M0 4L3 14L6 7L9 14L12 4",
  x: "M0 4L8 14M8 4L0 14",
  y: "M0 4L4 14M8 4L3 17Q2 18 0 18",
  z: "M0 4L8 4L0 14L8 14",
};
for (const [letter, path] of Object.entries(lower))
  add(
    letter,
    ["i", "l"].includes(letter)
      ? 3
      : letter === "j"
        ? 5
        : ["m", "w"].includes(letter)
          ? 12
          : ["f", "r"].includes(letter)
            ? 6
            : 9,
    path,
  );
const ru: Record<string, string> = {
  Б: "M10 0L0 0L0 14L5 14Q10 14 10 10Q10 6 5 6L0 6",
  Г: "M0 14L0 0L10 0",
  Д: "M0 14L3 0L10 0L10 14M0 14L12 14M0 14L0 17M12 14L12 17",
  Ж: "M0 0L12 14M12 0L0 14M6 0L6 14",
  З: "M0 2Q2 0 5 0Q10 0 10 3.5Q10 7 5 7M5 7Q11 7 11 10.5Q11 14 5 14Q2 14 0 12",
  И: "M0 0L0 14L10 0L10 14",
  Л: "M0 14L3 0L10 0L10 14",
  П: "M0 14L0 0L10 0L10 14",
  У: "M0 0L5 8M10 0L4 12Q3 14 0 14",
  Ф: "M7 0L7 14M7 2Q0 2 0 7Q0 12 7 12Q14 12 14 7Q14 2 7 2",
  Ц: "M0 0L0 14L10 14L10 0M10 14L12 14L12 17",
  Ч: "M0 0L0 5Q0 8 5 8L10 8M10 0L10 14",
  Ш: "M0 0L0 14L12 14L12 0M6 0L6 14",
  Щ: "M0 0L0 14L12 14L12 0M6 0L6 14M12 14L14 14L14 17",
  Ъ: "M0 0L4 0L4 14L9 14Q14 14 14 10Q14 6 9 6L4 6",
  Ы: "M0 0L0 14L4 14Q9 14 9 10Q9 6 4 6L0 6M13 0L13 14",
  Ь: "M0 0L0 14L5 14Q10 14 10 10Q10 6 5 6L0 6",
  Э: "M0 2Q3 0 5 0Q11 0 11 7Q11 14 5 14Q3 14 0 12M4 7L11 7",
  Ю: "M0 0L0 14M0 7L5 7M10 0Q5 0 5 7Q5 14 10 14Q15 14 15 7Q15 0 10 0",
  Я: "M10 14L10 0L5 0Q0 0 0 4Q0 8 5 8L10 8M5 8L0 14",
};
for (const [c, path] of Object.entries(ru))
  add(
    c,
    c === "Ф" || c === "Ъ" || c === "Щ"
      ? 14
      : c === "Ы"
        ? 13
        : c === "Ю"
          ? 15
          : ["Ж", "Ц", "Ш", "Д"].includes(c)
            ? 12
            : 11,
    path,
  );
for (const [c, latin] of Object.entries({
  А: "A",
  В: "B",
  С: "C",
  Е: "E",
  Н: "H",
  К: "K",
  М: "M",
  О: "O",
  Р: "P",
  Т: "T",
  Х: "X",
}))
  glyphs[c] = glyphs[latin];
for (const c of "АБВГДЕЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ") {
  const source = glyphs[c === "Й" ? "И" : c];
  glyphs[c.toLowerCase()] = {
    width: source.width * 0.8,
    commands: source.commands.map((command) => ({
      op: command.op,
      v: command.v.map((n, i) => (i % 2 ? n * 0.72 + 3.92 : n * 0.8)),
    })),
  };
}
for (const [c, latin] of Object.entries({ а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x" }))
  glyphs[c] = glyphs[latin];
glyphs["Й"] = {
  width: 11,
  commands: [...glyphs["И"].commands, { op: "M", v: [2, -3] }, { op: "Q", v: [5, 0, 8, -3] }],
};
glyphs["й"] = {
  width: 9,
  commands: [...glyphs["и"].commands, { op: "M", v: [2, 1] }, { op: "Q", v: [4, 3, 6, 1] }],
};
glyphs["Ё"] = {
  width: 11,
  commands: [
    ...glyphs["Е"].commands,
    { op: "M", v: [3, -3] },
    { op: "L", v: [3, -2.95] },
    { op: "M", v: [8, -3] },
    { op: "L", v: [8, -2.95] },
  ],
};
glyphs["ё"] = {
  width: 9,
  commands: [
    ...glyphs.e.commands,
    { op: "M", v: [2, 1] },
    { op: "L", v: [2, 1.05] },
    { op: "M", v: [6, 1] },
    { op: "L", v: [6, 1.05] },
  ],
};
const numbers = [
  "M5 0Q0 0 0 7Q0 14 5 14Q10 14 10 7Q10 0 5 0",
  "M1 3L5 0L5 14",
  "M0 3Q0 0 5 0Q10 0 10 3Q10 6 5 10L0 14L10 14",
  "M0 1L10 1L5 6Q10 6 10 10Q10 14 5 14Q1 14 0 12",
  "M8 14L8 0L0 10L11 10",
  "M10 0L0 0L0 6Q3 5 5 5Q10 5 10 10Q10 14 5 14Q2 14 0 12",
  "M9 1Q0 0 0 9Q0 14 5 14Q10 14 10 10Q10 6 5 6Q1 6 0 9",
  "M0 0L10 0L3 14",
  "M5 0Q0 0 0 3.5Q0 7 5 7Q10 7 10 10.5Q10 14 5 14Q0 14 0 10.5Q0 7 5 7Q10 7 10 3.5Q10 0 5 0",
  "M1 14Q10 14 10 5Q10 0 5 0Q0 0 0 4Q0 8 5 8Q9 8 10 5",
];
numbers.forEach((p, i) => add(String(i), i === 1 ? 6 : 11, p));
for (const [c, p] of Object.entries({
  ".": "M1 14L1 14.05",
  ",": "M2 13L0 17",
  ":": "M1 5L1 5.05M1 12L1 12.05",
  ";": "M2 5L2 5.05M2 12L0 16",
  "+": "M0 7L10 7M5 2L5 12",
  "-": "M0 7L10 7",
  "=": "M0 4L10 4M0 10L10 10",
  "/": "M0 14L8 0",
  "(": "M5 0Q0 7 5 14",
  ")": "M0 0Q5 7 0 14",
  "[": "M5 0L0 0L0 14L5 14",
  "]": "M0 0L5 0L5 14L0 14",
  "{": "M6 0Q2 0 2 4Q2 7 0 7Q2 7 2 10Q2 14 6 14",
  "}": "M0 0Q4 0 4 4Q4 7 6 7Q4 7 4 10Q4 14 0 14",
  "!": "M2 0L2 10M2 14L2 14.05",
  "?": "M0 3Q0 0 5 0Q10 0 10 3Q10 6 5 8L5 10M5 14L5 14.05",
  "%": "M0 14L10 0M2 0Q0 0 0 2Q0 4 2 4Q4 4 4 2Q4 0 2 0M8 10Q6 10 6 12Q6 14 8 14Q10 14 10 12Q10 10 8 10",
  "<": "M8 2L0 7L8 12",
  ">": "M0 2L8 7L0 12",
  _: "M0 16L10 16",
  "×": "M0 2L10 12M10 2L0 12",
  "÷": "M0 7L10 7M5 2L5 2.05M5 12L5 12.05",
  "±": "M0 5L10 5M5 0L5 10M0 14L10 14",
  "|": "M1 0L1 14",
  "°": "M3 0Q0 0 0 3Q0 6 3 6Q6 6 6 3Q6 0 3 0",
  "'": "M1 0L1 4",
  '"': "M0 0L0 4M4 0L4 4",
}))
  add(c, [".", ",", ":", ";", "!", "|", "'"].includes(c) ? 4 : 11, p);
for (const [c, p] of Object.entries({
  α: "M9 5Q6 4 4 4Q0 4 0 9Q0 14 4 14Q7 14 9 5M9 5L8 11Q8 14 11 14",
  β: "M0 18L0 5Q0 0 5 0Q10 0 9 4Q8 7 4 7Q11 7 10 11Q9 15 4 14L0 13",
  γ: "M0 4Q6 2 6 10L4 18M10 4L4 18",
  δ: "M8 0L2 0Q2 3 6 5Q10 7 9 11Q8 15 4 14Q0 14 0 10Q0 6 6 5",
  ε: "M9 5Q0 1 0 7L6 7M0 7Q0 16 9 13",
  θ: "M5 0Q0 0 0 7Q0 14 5 14Q10 14 10 7Q10 0 5 0M0 7L10 7",
  λ: "M0 0Q4 0 5 6L10 14M5 6L0 14",
  μ: "M0 4L0 18M0 10Q0 15 4 14Q7 14 8 10M8 4L8 14",
  π: "M0 4L12 4M3 4L2 14M9 4L9 12Q9 15 12 14",
  ρ: "M0 18L0 9Q0 4 5 4Q10 4 10 9Q10 14 5 14Q0 14 0 9",
  σ: "M11 4L4 4Q0 4 0 9Q0 14 5 14Q10 14 10 9L7 4",
  φ: "M6 0L6 18M6 4Q0 4 0 9Q0 14 6 14Q12 14 12 9Q12 4 6 4",
  ω: "M1 4Q0 7 0 10Q0 14 3 14Q6 14 6 9Q6 14 9 14Q12 14 12 10Q12 7 11 4",
  Δ: "M0 14L6 0L12 14L0 14",
  Γ: "M0 14L0 0L10 0",
  Θ: "M5 0Q0 0 0 7Q0 14 5 14Q10 14 10 7Q10 0 5 0M2 7L8 7",
  Λ: "M0 14L6 0L12 14",
  Π: "M0 14L0 0L12 0L12 14",
  Σ: "M12 0L0 0L7 7L0 14L12 14",
  Φ: "M7 0L7 14M7 2Q0 2 0 7Q0 12 7 12Q14 12 14 7Q14 2 7 2",
  Ω: "M0 14L4 14L4 12Q0 10 0 6Q0 0 7 0Q14 0 14 6Q14 10 10 12L10 14L14 14",
  "·": "M5 7L5 7.05",
  "∓": "M0 5L10 5M0 12L10 12M5 7L5 17",
  "≤": "M9 1L0 6L9 11M0 15L10 15",
  "≥": "M0 1L9 6L0 11M0 15L10 15",
  "≠": "M0 4L10 4M0 10L10 10M8 0L2 14",
  "≈": "M0 5Q2 2 5 5Q8 8 10 5M0 11Q2 8 5 11Q8 14 10 11",
  "≡": "M0 2L10 2M0 7L10 7M0 12L10 12",
  "∞": "M7 7Q2 0 0 4Q-2 8 2 10Q5 12 7 7Q10 0 14 4Q17 8 13 10Q10 12 7 7",
  "∫": "M10 0Q5 -1 5 4L4 15Q4 19 0 18",
  "∑": "M12 0L0 0L7 7L0 14L12 14",
  "∏": "M0 0L14 0M2 0L2 16M12 0L12 16",
  "∈": "M10 2L5 2Q0 2 0 7Q0 12 5 12L10 12M0 7L9 7",
  "∉": "M10 2L5 2Q0 2 0 7Q0 12 5 12L10 12M0 7L9 7M9 0L1 14",
  "⊂": "M10 2L5 2Q0 2 0 7Q0 12 5 12L10 12",
  "⊆": "M10 1L5 1Q0 1 0 6Q0 11 5 11L10 11M0 15L10 15",
  "∪": "M0 0L0 8Q0 14 5 14Q10 14 10 8L10 0",
  "∩": "M0 14L0 6Q0 0 5 0Q10 0 10 6L10 14",
  "→": "M0 7L14 7M9 2L14 7L9 12",
  "←": "M14 7L0 7M5 2L0 7L5 12",
  "⇒": "M0 5L14 5M0 9L14 9M10 1L16 7L10 13",
  "⇔": "M2 5L14 5M2 9L14 9M6 1L0 7L6 13M10 1L16 7L10 13",
  "∂": "M2 2Q9 -2 10 6Q11 14 5 14Q0 14 0 10Q0 6 5 6Q8 6 10 8",
  "∇": "M0 0L6 14L12 0L0 0",
  "∀": "M0 0L6 14L12 0M3 7L9 7",
  "∃": "M0 0L10 0L10 14L0 14M2 7L10 7",
}))
  add(c, 14, p);
export function naturalCommands(text: string) {
  if (!canPrint(text)) throw Error("Неизвестный математический символ");
  const commands: Command[] = [];
  let advance = 0;
  for (const c of text) {
    if (c === " ") {
      advance += 6;
      continue;
    }
    const glyph = glyphs[c];
    for (const command of glyph.commands)
      commands.push({ op: command.op, v: command.v.map((n, i) => (i % 2 ? n : n + advance)) });
    advance += glyph.width + 3;
  }
  return { commands, width: Math.max(1, advance - 3) };
}
export function itemCommands(item: BoardItem): Command[] {
  return item.math
    ? formulaCommands(item.text || "", item.w || 0, item.h || 0, item.size, naturalCommands)
    : printedCommands(item.text || "", item.w || 0, item.h || 0, item.size);
}
export function normalizePrinted(text: string) {
  return text
    .normalize("NFC")
    .replace(/[\u2010-\u2014\u2212]/g, "-")
    .replace(/[«»“”]/g, '"')
    .replace(/[‘’]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}
export function canPrint(text: string) {
  return text.length > 0 && text.length <= 200 && Array.from(text).every((c) => c === " " || !!glyphs[c]);
}
const cache = new Map<string, Command[]>();
export function printedCommands(text: string, width: number, height: number, pen: number): Command[] {
  const key = JSON.stringify([text, width, height, pen]),
    cached = cache.get(key);
  if (cached) return cached;
  if (!canPrint(text) || !Number.isFinite(width) || !Number.isFinite(height) || width < pen || height < pen)
    return [];
  const commands: Command[] = [];
  let advance = 0;
  for (const c of text) {
    if (c === " ") {
      advance += 6;
      continue;
    }
    const glyph = glyphs[c];
    for (const command of glyph.commands)
      commands.push({ op: command.op, v: command.v.map((n, i) => (i % 2 ? n : n + advance)) });
    advance += glyph.width + 3;
  }
  const xs = commands.flatMap((c) => c.v.filter((_, i) => i % 2 === 0)),
    ys = commands.flatMap((c) => c.v.filter((_, i) => i % 2 === 1)),
    left = Math.min(...xs),
    top = Math.min(...ys),
    w = Math.max(...xs) - left || 1,
    h = Math.max(...ys) - top || 1,
    pad = pen / 2;
  const fitted = commands.map((c) => ({
    op: c.op,
    v: c.v.map((n, i) =>
      i % 2 ? pad + ((n - top) * (height - pen)) / h : pad + ((n - left) * (width - pen)) / w,
    ),
  }));
  if (cache.size >= 256) cache.delete(cache.keys().next().value!);
  cache.set(key, fitted);
  return fitted;
}
export function letteringCommands(item: BoardItem): Command[] {
  const commands = itemCommands(item);
  return usesCalligraphy(item)
    ? commands.map((c) => ({
        op: c.op,
        v: c.v.flatMap((v, n, all) => (n % 2 ? [] : inverseNibPoint(v, all[n + 1]))),
      }))
    : commands;
}
export function letteringTransform(item: BoardItem) {
  const m = CALLIGRAPHY_NIB;
  return usesCalligraphy(item) ? `matrix(${m.a} ${m.b} ${m.c} ${m.d} 0 0)` : undefined;
}
export function printedPath(item: BoardItem) {
  return letteringCommands(item)
    .map((c) => c.op + c.v.map((n) => +n.toFixed(3)).join(" "))
    .join("");
}
export function drawPrintedText(ctx: CanvasRenderingContext2D, item: BoardItem) {
  ctx.save();
  ctx.translate(item.x, item.y);
  ctx.strokeStyle = item.color;
  ctx.lineWidth = item.size;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  if (usesCalligraphy(item)) {
    const m = CALLIGRAPHY_NIB;
    ctx.transform(m.a, m.b, m.c, m.d, 0, 0);
  }
  ctx.beginPath();
  for (const c of letteringCommands(item)) {
    if (c.op === "M") ctx.moveTo(c.v[0], c.v[1]);
    else if (c.op === "L") ctx.lineTo(c.v[0], c.v[1]);
    else if (c.op === "Q") ctx.quadraticCurveTo(c.v[0], c.v[1], c.v[2], c.v[3]);
    else ctx.bezierCurveTo(c.v[0], c.v[1], c.v[2], c.v[3], c.v[4], c.v[5]);
  }
  ctx.stroke();
  ctx.restore();
}
