import type { BoardItem } from "./board";

// UTF-16 offsets match DOM selections. Only the three supported marks cross the wire.
export const marks = { bold: 1, italic: 2, underline: 4 } as const;
export type Format = keyof typeof marks;
export type Runs = NonNullable<BoardItem["runs"]>;
export type TextPart = { text: string; flags: number };

export function flagsOf(item: BoardItem) {
  return (item.bold ? marks.bold : 0) | (item.italic ? marks.italic : 0) | (item.underline ? marks.underline : 0);
}

export function appendRun(runs: Runs, end: number, flags: number) {
  const last = runs.at(-1);
  if (last && last[1] === flags) last[0] = end;
  else runs.push([end, flags]);
}

// Uniform text keeps the original representation, including on older boards.
export function formatting(runs: Runs) {
  const flags = runs.length === 1 ? runs[0][1] : 0;
  return {
    bold: Boolean(flags & marks.bold),
    italic: flags & marks.italic ? true : undefined,
    underline: flags & marks.underline ? true : undefined,
    runs: runs.length > 1 ? runs : undefined,
  };
}

export function cleanRuns(text: string, input: Runs): Runs {
  if (!Array.isArray(input) || !input.length || input.length > text.length) throw Error("Invalid text runs");
  const runs: Runs = [];
  let offset = 0;
  for (const pair of input) {
    if (!Array.isArray(pair) || pair.length !== 2) throw Error("Invalid text run");
    const [end, flags] = pair;
    if (!Number.isInteger(end) || end <= offset || end > text.length ||
        !Number.isInteger(flags) || flags < 0 || flags > 7 ||
        (end < text.length && text.charCodeAt(end) >= 0xdc00 && text.charCodeAt(end) <= 0xdfff))
      throw Error("Invalid text range");
    appendRun(runs, end, flags);
    offset = end;
  }
  if (offset !== text.length) throw Error("Incomplete text ranges");
  return runs;
}

// Wrapping and rendering use offsets in the original text, even across blank lines.
export function partsIn(text: string, runs: Runs, from: number, to: number) {
  let lo = 0, hi = runs.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (runs[mid][0] <= from) lo = mid + 1;
    else hi = mid;
  }
  const parts: TextPart[] = [];
  for (let i = lo; i < runs.length && from < to; i++) {
    const [end, flags] = runs[i];
    parts.push({ text: text.slice(from, Math.min(end, to)), flags });
    from = end;
  }
  return parts;
}
