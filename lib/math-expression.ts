/** A bounded math syntax tree. No HTML, arbitrary TeX macros or executable markup. */
type MathExpression =
  | { type: "text"; value: string }
  | { type: "row"; children: MathExpression[] }
  | { type: "frac"; numerator: MathExpression; denominator: MathExpression }
  | { type: "sqrt"; value: MathExpression; index?: MathExpression }
  | { type: "scripts"; base: MathExpression; sup?: MathExpression; sub?: MathExpression };
type PenCommand = { op: "M" | "L" | "Q" | "C"; v: number[] };
const symbols: Record<string, string> = {
  alpha: "α",
  beta: "β",
  gamma: "γ",
  delta: "δ",
  epsilon: "ε",
  theta: "θ",
  lambda: "λ",
  mu: "μ",
  pi: "π",
  rho: "ρ",
  sigma: "σ",
  phi: "φ",
  omega: "ω",
  Delta: "Δ",
  Gamma: "Γ",
  Theta: "Θ",
  Lambda: "Λ",
  Pi: "Π",
  Sigma: "Σ",
  Phi: "Φ",
  Omega: "Ω",
  times: "×",
  cdot: "·",
  div: "÷",
  pm: "±",
  mp: "∓",
  le: "≤",
  leq: "≤",
  ge: "≥",
  geq: "≥",
  ne: "≠",
  neq: "≠",
  approx: "≈",
  equiv: "≡",
  infty: "∞",
  int: "∫",
  sum: "∑",
  prod: "∏",
  in: "∈",
  notin: "∉",
  subset: "⊂",
  subseteq: "⊆",
  cup: "∪",
  cap: "∩",
  to: "→",
  rightarrow: "→",
  leftarrow: "←",
  Rightarrow: "⇒",
  Leftrightarrow: "⇔",
  partial: "∂",
  nabla: "∇",
  forall: "∀",
  exists: "∃",
  degree: "°",
};
const allowed =
  /^[a-zA-Zа-яА-ЯёЁ0-9.,:+\-=/%()\[\]|!?'"<>×÷±∓·≤≥≠≈≡∞∫∑∏∈∉⊂⊆∪∩→←⇒⇔∂∇∀∃°αβγδεθλμπρσφωΔΓΘΛΠΣΦΩ]+$/u;
function mathText(value: string): Extract<MathExpression, { type: "text" }> {
  if (!value || !allowed.test(value)) throw Error("Не удалось прочитать математические символы");
  return { type: "text", value };
}
function parseMath(source: string): MathExpression {
  if (typeof source !== "string" || !source.trim() || source.length > 600)
    throw Error("Формула должна содержать не более 600 знаков");
  let index = 0,
    tokens = 0;
  const skip = () => {
    while (/\s/.test(source[index] || "") && index < source.length) index++;
  };
  function group(depth: number, closing?: string): MathExpression {
    if (depth > 10) throw Error("Слишком сложная формула");
    const children: MathExpression[] = [];
    while (index < source.length) {
      skip();
      if (index >= source.length) break;
      if (closing && source[index] === closing) {
        index++;
        return row(children);
      }
      if (source[index] === "}") throw Error("Проверьте скобки в формуле");
      if (source[index] === "^" || source[index] === "_") {
        const marker = source[index++];
        if (!children.length) throw Error("Перед индексом нужна буква или число");
        const value = atom(depth + 1);
        if (!mathLatex(value)) throw Error("Не дописан индекс");
        const previous = children.pop()!,
          script = previous.type === "scripts" ? previous : { type: "scripts" as const, base: previous };
        if (marker === "^") {
          if (script.sup) throw Error("Повторная степень");
          script.sup = value;
        } else {
          if (script.sub) throw Error("Повторный индекс");
          script.sub = value;
        }
        children.push(script);
        continue;
      }
      children.push(atom(depth + 1));
      if (++tokens > 200) throw Error("Слишком длинная формула");
    }
    if (closing) throw Error("Проверьте скобки в формуле");
    return row(children);
  }
  function atom(depth: number): MathExpression {
    if (depth > 10) throw Error("Слишком сложная формула");
    skip();
    const character = source[index++];
    if (!character) throw Error("Не дописан элемент формулы");
    if (character === "{") return group(depth, "}");
    if (character === "\\") {
      const match = source.slice(index).match(/^[a-zA-Z]+/);
      if (!match) {
        const escaped = source[index++];
        if ([",", ";", "!", " "].includes(escaped)) return { type: "row", children: [] };
        throw Error("Неизвестная команда формулы");
      }
      index += match[0].length;
      const name = match[0];
      if (name === "frac" || name === "dfrac" || name === "tfrac") {
        const numerator = atom(depth + 1),
          denominator = atom(depth + 1);
        if (!mathLatex(numerator) || !mathLatex(denominator)) throw Error("Не дописана дробь");
        return { type: "frac", numerator, denominator };
      }
      if (name === "sqrt") {
        skip();
        let rootIndex: MathExpression | undefined;
        if (source[index] === "[") {
          index++;
          rootIndex = group(depth + 1, "]");
        }
        const value = atom(depth + 1);
        if (!mathLatex(value)) throw Error("Не дописан корень");
        return { type: "sqrt", value, ...(rootIndex ? { index: rootIndex } : {}) };
      }
      if (name === "left" || name === "right") return atom(depth + 1);
      if (symbols[name]) return mathText(symbols[name]);
      if (
        [
          "sin",
          "cos",
          "tan",
          "cot",
          "tg",
          "ctg",
          "log",
          "ln",
          "lim",
          "min",
          "max",
          "exp",
          "arcsin",
          "arccos",
          "arctan",
        ].includes(name)
      )
        return mathText(name);
      throw Error("Команда \\" + name + " пока не поддерживается");
    }
    if (/[\s^_}\\]/.test(character)) throw Error("Проверьте запись формулы");
    return mathText(character);
  }
  const result = group(0);
  if (!mathLatex(result)) throw Error("Пустая формула");
  return result;
}
function row(children: MathExpression[]): MathExpression {
  if (children.length === 1) return children[0];
  return { type: "row", children };
}
function mathLatex(node: MathExpression): string {
  if (node.type === "text") return node.value;
  if (node.type === "row") return node.children.map(mathLatex).join("");
  if (node.type === "frac") return `\\frac{${mathLatex(node.numerator)}}{${mathLatex(node.denominator)}}`;
  if (node.type === "sqrt")
    return `\\sqrt${node.index ? "[" + mathLatex(node.index) + "]" : ""}{${mathLatex(node.value)}}`;
  return `{${mathLatex(node.base)}}${node.sub ? "_{" + mathLatex(node.sub) + "}" : ""}${node.sup ? "^{" + mathLatex(node.sup) + "}" : ""}`;
}
export function canPrintMath(value: string) {
  try {
    parseMath(value);
    return true;
  } catch {
    return false;
  }
}
export function normalizeMath(value: string) {
  return mathLatex(
    parseMath(
      value
        .normalize("NFC")
        .replace(/[\u2010-\u2014\u2212]/g, "-")
        .replace(/²/g, "^{2}")
        .replace(/³/g, "^{3}"),
    ),
  );
}
type Box = { w: number; h: number; baseline: number; commands: PenCommand[] };
type MathFont = (text: string) => { width: number; commands: PenCommand[] };
function shifted(box: Box, x: number, y: number, scale = 1) {
  return box.commands.map((c) => ({ op: c.op, v: c.v.map((v, i) => v * scale + (i % 2 ? y : x)) }));
}
function layout(node: MathExpression, font: MathFont): Box {
  if (node.type === "text") {
    const glyph = font(node.value);
    return { w: glyph.width, h: 18, baseline: 14, commands: glyph.commands };
  }
  if (node.type === "row") {
    const parts = node.children.map((n) => layout(n, font)),
      baseline = Math.max(14, ...parts.map((p) => p.baseline)),
      bottom = Math.max(4, ...parts.map((p) => p.h - p.baseline)),
      commands: PenCommand[] = [];
    let x = 0;
    for (const part of parts) {
      commands.push(...shifted(part, x, baseline - part.baseline));
      x += part.w + 1.5;
    }
    return { w: Math.max(1, x - 1.5), h: baseline + bottom, baseline, commands };
  }
  if (node.type === "frac") {
    const numerator = layout(node.numerator, font),
      denominator = layout(node.denominator, font),
      scale = 0.85,
      w = Math.max(numerator.w, denominator.w) * scale + 8,
      bar = numerator.h * scale + 3,
      baseline = bar + 7;
    return {
      w,
      h: bar + 4 + denominator.h * scale,
      baseline,
      commands: [
        ...shifted(numerator, (w - numerator.w * scale) / 2, 0, scale),
        { op: "M", v: [0, bar] },
        { op: "L", v: [w, bar] },
        ...shifted(denominator, (w - denominator.w * scale) / 2, bar + 4, scale),
      ],
    };
  }
  if (node.type === "sqrt") {
    const value = layout(node.value, font),
      rootIndex = node.index ? layout(node.index, font) : null,
      lead = rootIndex ? Math.max(12, rootIndex.w * 0.5) : 10,
      top = rootIndex ? Math.max(3, rootIndex.h * 0.5 - 5) : 3,
      h = value.h + top + 3,
      w = lead + value.w + 3,
      commands: PenCommand[] = [
        { op: "M", v: [lead - 10, top + value.h * 0.55] },
        { op: "L", v: [lead - 7, top + value.h * 0.45] },
        { op: "L", v: [lead - 4, h - 2] },
        { op: "L", v: [lead, top] },
        { op: "L", v: [w, top] },
        ...shifted(value, lead + 2, top + 3),
      ];
    if (rootIndex) commands.push(...shifted(rootIndex, 0, 0, 0.5));
    return { w, h, baseline: top + 3 + value.baseline, commands };
  }
  const base = layout(node.base, font),
    sup = node.sup ? layout(node.sup, font) : null,
    sub = node.sub ? layout(node.sub, font) : null,
    scale = 0.6,
    supY = sup ? -sup.h * scale * 0.55 : 0,
    subY = base.baseline + 2,
    top = Math.min(0, supY),
    w = base.w + 1 + Math.max(sup?.w || 0, sub?.w || 0) * scale,
    h = Math.max(base.h, sub ? subY + sub.h * scale : 0) - top,
    commands = shifted(base, 0, -top);
  if (sup) commands.push(...shifted(sup, base.w + 1, supY - top, scale));
  if (sub) commands.push(...shifted(sub, base.w + 1, subY - top, scale));
  return { w, h, baseline: base.baseline - top, commands };
}
export function formulaCommands(
  source: string,
  width: number,
  height: number,
  pen: number,
  font: MathFont,
): PenCommand[] {
  if (
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    !Number.isFinite(pen) ||
    width < pen ||
    height < pen
  )
    return [];
  const box = layout(parseMath(source), font),
    xs = box.commands.flatMap((c) => c.v.filter((_, i) => i % 2 === 0)),
    ys = box.commands.flatMap((c) => c.v.filter((_, i) => i % 2 === 1)),
    x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x || 1,
    h = Math.max(...ys) - y || 1;
  return box.commands.map((c) => ({
    op: c.op,
    v: c.v.map(
      (n, i) => pen / 2 + ((n - (i % 2 ? y : x)) * (i % 2 ? height - pen : width - pen)) / (i % 2 ? h : w),
    ),
  }));
}
