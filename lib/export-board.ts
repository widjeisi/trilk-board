import { textStyle } from "./board-text.ts";
import { noteLayout, noteInset, partFont, textLayout, type TextLine } from "./note-layout.ts";
import { marks } from "./text-runs.ts";
import { bounds } from "./selection.ts";
import { drawStroke, type BoardItem } from "./board.ts";
import { drawFill } from "./fill.ts";
import { imageUrl } from "./image-format.ts";
import { loadRasterImage } from "./image-client.ts";
import { drawGeometry, geometryForDisplay } from "./geometry.ts";
import { drawPrintedText } from "./printed-text.ts";

// Canvas doesn't draw text decorations. Use the same alignment and width cap as fillText.
function writePart(
  c: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, underline?: boolean, maxWidth?: number,
) {
  c.fillText(text, x, y, maxWidth);
  if (!underline || !text.trim()) return;
  const metrics = c.measureText(text);
  const width = Math.min(metrics.width, maxWidth ?? Infinity);
  const anchor = c.textAlign === "center" ? .5 : c.textAlign === "right" ? 1 : 0;
  const baseline = Math.abs(metrics.alphabeticBaseline) || size * .9;
  c.fillRect(x - width * anchor, y + baseline + size * .08, width, Math.max(1, size * .06));
}

function writeLine(c: CanvasRenderingContext2D, item: BoardItem, line: TextLine, x: number, y: number, maxWidth?: number) {
  if (!line.parts) return writePart(c, line.text, x, y, item.size, item.underline, maxWidth);
  const parts = line.parts.map(part => {
    const font = partFont(item, part.flags);
    c.font = font;
    return { ...part, font, width: c.measureText(part.text).width };
  });
  const width = parts.reduce((sum, part) => sum + part.width, 0);
  const anchor = c.textAlign === "center" ? .5 : c.textAlign === "right" ? 1 : 0;
  const scale = maxWidth && width > maxWidth ? maxWidth / width : 1;
  c.save();
  c.textAlign = "left";
  x -= width * scale * anchor;
  for (const part of parts) {
    c.font = part.font;
    writePart(c, part.text, x, y, item.size, Boolean(part.flags & marks.underline), scale < 1 ? part.width * scale : undefined);
    x += part.width * scale;
  }
  c.restore();
}

export async function exportBoardPNG(
  source: ReadonlyMap<string, BoardItem>,
  roomId: string,
  title: string,
  notify: (s: string) => void,
) {
  const snapshot = new Map(source);
  const all = [...snapshot.values()].filter((i) => !i.fading);
  if (!all.length) {
    notify("На доске пока ничего нет");
    return;
  }
  const display = geometryForDisplay(snapshot);
  const bb = all.map((i) => bounds(i, snapshot)),
    x = Math.min(...bb.map((b) => b.x)) - 40,
    y = Math.min(...bb.map((b) => b.y)) - 40,
    w = Math.max(...bb.map((b) => b.x + b.w)) - x + 40,
    h = Math.max(...bb.map((b) => b.y + b.h)) - y + 40,
    scale = Math.min(2, 4096 / Math.max(w, h)),
    canvas = document.createElement("canvas");
  canvas.width = Math.ceil(w * scale);
  canvas.height = Math.ceil(h * scale);
  const c = canvas.getContext("2d", { desynchronized: true })!;
  c.scale(scale, scale);
  c.fillStyle = "#f5f7fc";
  c.fillRect(0, 0, w, h);
  c.translate(-x, -y);
  for (const i of [
    ...all.filter((i) => i.kind === "fill"),
    ...all.filter((i) => i.kind !== "stroke" && i.kind !== "fill"),
    ...all.filter((i) => i.kind === "stroke"),
  ]) {
    if (i.kind === "fill") {
      drawFill(c, i);
      continue;
    }
    if (i.kind === "image") {
      try {
        const image = await loadRasterImage(imageUrl(roomId, i.assetId!));
        c.drawImage(image, i.x, i.y, i.w!, i.h!);
      } catch {
        notify("Не удалось загрузить изображение для экспорта. Попробуйте ещё раз.");
        return;
      }
      continue;
    }
    if (i.kind === "geometry") {
      drawGeometry(c, i, snapshot, { x, y, w, h }, undefined, true, display);
      continue;
    }
    if (i.kind === "stroke") {
      drawStroke(c, i);
      continue;
    }
    c.fillStyle = i.color;
    c.strokeStyle = i.color;
    c.lineWidth = i.size;
    if (i.kind === "text" && i.printed) {
      drawPrintedText(c, i);
      continue;
    }
    if (i.kind === "note" || i.kind === "text") {
      c.save();
      c.textAlign = i.align ?? "left";
      const anchor = i.align === "center" ? .5 : i.align === "right" ? 1 : 0;
      c.textBaseline = "top";
      if (i.kind === "note") {
        const layout = noteLayout(i);
        const width = i.w ?? 215;
        const inner = Math.max(1, width - 2 * noteInset);
        c.fillRect(i.x, i.y, width, layout.height);
        c.fillStyle = "#15223e";
        if (i.align) c.letterSpacing = "-0.2px";
        for (const row of layout.rows) {
          c.font = row.font;
          writeLine(c, i, row, i.x + noteInset + inner * anchor, i.y + row.top, inner);
        }
      } else {
        const style = textStyle(i.size, i.bold, i.italic);
        const layout = textLayout(i);
        c.font = style.font;
        c.letterSpacing = style.letterSpacing;
        layout.lines.forEach((line, n) => {
          writeLine(c, i, line, i.x + layout.width * anchor, i.y + n * style.lineHeight);
        });
      }
      c.restore();
      continue;
    }
    if (i.kind === "rect" || i.kind === "ellipse") {
      const b = bounds(i, snapshot);
      c.beginPath();
      if (i.kind === "rect") c.rect(b.x, b.y, b.w, b.h);
      else c.ellipse(b.x + b.w / 2, b.y + b.h / 2, b.w / 2, b.h / 2, 0, 0, Math.PI * 2);
      if (i.fill) {
        c.save();
        c.globalAlpha = i.fillOpacity ?? 0.25;
        c.fillStyle = i.fill;
        c.fill();
        c.restore();
      }
      c.stroke();
    }
    if (i.kind === "arrow") {
      const xx = i.x + (i.w || 0),
        yy = i.y + (i.h || 0),
        a = Math.atan2(i.h || 0, i.w || 0);
      c.beginPath();
      c.moveTo(i.x, i.y);
      c.lineTo(xx, yy);
      c.lineTo(xx - 12 * Math.cos(a - 0.5), yy - 12 * Math.sin(a - 0.5));
      c.moveTo(xx, yy);
      c.lineTo(xx - 12 * Math.cos(a + 0.5), yy - 12 * Math.sin(a + 0.5));
      c.stroke();
    }
  }
  canvas.toBlob((blob) => {
    if (!blob) {
      notify("Не удалось создать PNG. Попробуйте ещё раз.");
      return;
    }
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = title + ".png";
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    notify("Доска экспортирована в PNG");
  });
}
