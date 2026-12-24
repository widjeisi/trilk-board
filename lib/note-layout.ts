import { boardTextFont, textStyle } from "./board-text.ts";
import { marks, partsIn, type TextPart } from "./text-runs.ts";
import type { BoardItem } from "./board";

type Row = TextLine & {
  role: "number" | "title" | "body";
  top: number;
  font: string;
  lineHeight: number;
};
type Layout = { height: number; rows: Row[] };
const cache = new WeakMap<BoardItem, Layout>();
const segments = typeof Intl.Segmenter === "function" ? new Intl.Segmenter(undefined, {granularity:"grapheme"}) : null;
let canvas: CanvasRenderingContext2D | null = null;
export const noteInset = 23;

function measureContext() {
  if (!canvas && typeof document !== "undefined" && document.createElement)
    canvas = document.createElement("canvas").getContext("2d");
  return canvas;
}

export type TextLine = { text: string; parts?: TextPart[] };

export function partFont(item: BoardItem, flags: number) {
  const weight = flags & marks.bold ? (item.kind === "note" ? 700 : 750) : 400;
  return boardTextFont(item.size, weight, Boolean(flags & marks.italic));
}

function paragraphs(text: string) {
  let offset = 0;
  return text.split("\n").map(line => {
    const start = offset;
    offset += line.length + 1;
    return { text: line.replace(/\r$/, ""), start };
  });
}

// Keep source offsets while wrapping. Repeated words, tabs and trimmed spaces
// at a soft break must not move formatting onto a neighbouring character.
function wrap(item: BoardItem, paragraph: { text: string; start: number }, width: number | undefined,
  ctx: CanvasRenderingContext2D | null): TextLine[] {
  const { text, start } = paragraph;
  const lines: TextLine[] = [];
  const expand = (s: string) => s.replaceAll("\t", "    ");
  const parts = (from: number, to: number) => item.runs
    ? partsIn(item.text!, item.runs, start + from, start + to).map(p => ({ ...p, text: expand(p.text) }))
    : undefined;
  function push(from: number, to: number) {
    lines.push({ text: expand(text.slice(from, to)), parts: parts(from, to) });
  }
  function fits(from: number, to: number) {
    if (!width || !ctx?.measureText) return true;
    const styled = parts(from, to);
    if (!styled) return ctx.measureText(expand(text.slice(from, to))).width <= width;
    let length = 0;
    for (const part of styled) {
      ctx.font = partFont(item, part.flags);
      length += ctx.measureText(part.text).width;
      if (length > width) return false;
    }
    return true;
  }

  let from = 0;
  if (!fits(0, text.length)) {
    for (const match of text.matchAll(/\S+|\s+/gu)) {
      const word = match[0], pos = match.index, end = pos + word.length;
      if (fits(from, end)) continue;
      const previous = text.slice(from, pos).trimEnd();
      if (previous) push(from, from + previous.length);
      from = pos;
      if (!word.trim()) {
        from = end;
        continue;
      }
      if (fits(from, end)) continue;
      // A soft break must never divide an emoji or a combining sequence.
      const chars = segments ? Array.from(segments.segment(word), s => s.segment) : Array.from(word);
      let cursor = pos;
      for (const char of chars) {
        if (cursor > from && !fits(from, cursor + char.length)) {
          push(from, cursor);
          from = cursor;
        }
        cursor += char.length;
      }
    }
  }
  if (from < text.length || !lines.length) push(from, text.length);
  return lines;
}

type TextLayout = { lines: TextLine[]; width: number; height: number };
const textCache = new WeakMap<BoardItem, TextLayout>();

export function textLayout(item: BoardItem): TextLayout {
  const cached = textCache.get(item);
  if (cached) return cached;
  const style = textStyle(item.size, item.bold, item.italic);
  const ctx = measureContext();
  if (ctx) {
    ctx.font = style.font;
    ctx.letterSpacing = style.letterSpacing;
  }
  const box = item.align ? item.w : undefined;
  const lines = paragraphs(item.text ?? "").flatMap(p => wrap(item, p, box, ctx));
  const width = box ?? Math.max(...lines.map(({ text }) => ctx?.measureText
    ? ctx.measureText(text).width : text.length * item.size * .59));
  const result = { lines, width, height: lines.length * style.lineHeight };
  if (ctx) textCache.set(item, result);
  return result;
}

// Resize in board coordinates and keep the opposite edge fixed.
export function resizeTextBox(item: BoardItem, left: boolean, delta: number): BoardItem {
  const width = item.kind === "note" ? item.w ?? 215 : textLayout(item).width;
  const min = Math.max(item.kind === "note" ? 112 : 64, item.size * 2 + (item.kind === "note" ? 2 * noteInset : 0));
  const w = Math.max(min, Math.min(10000, width + (left ? -delta : delta)));
  return { ...item, w, x: left ? item.x + width - w : item.x, align: item.align ?? "left" };
}

// Use the same rows for the DOM, hit testing, framing and PNG. No DOM layout
// reads while drawing, and the stored text and original dimensions stay intact.
export function noteLayout(item: BoardItem): Layout {
  const cached = cache.get(item);
  if (cached) return cached;
  const canvas = measureContext();
  const width = Math.max(1, (item.w ?? 215) - 2 * noteInset);
  let top = noteInset;
  const rows: Row[] = [];
  const blocks = paragraphs(item.text ?? "");
  const numbered = /^\d\d$/.test(blocks[0].text);
  for (const [i, paragraph] of blocks.entries()) {
    const role = item.align ? "body" : numbered && i === 0 ? "number" : i === 1 ? "title" : "body";
    const size = role === "number" ? 12 : role === "title" ? 17 : item.size;
    const font = boardTextFont(size, role === "body" && !item.bold ? 400 : 700, item.italic);
    const lineHeight = size * 1.45;
    if (canvas) {
      canvas.font = font;
      canvas.letterSpacing = item.align ? "-0.2px" : "0px";
    }
    for (const line of wrap(item, paragraph, width, canvas)) {
      rows.push({ ...line, top, font, role, lineHeight });
      top += lineHeight;
    }
    if (role === "number") top += 10;
  }
  const height = Math.max(item.h ?? 192, canvas?.measureText ? Math.ceil(top + 18) : 0);
  const layout = {height, rows};
  if (canvas) cache.set(item,layout);
  return layout;
}
