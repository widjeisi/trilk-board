import { usesCalligraphy } from "./calligraphy.ts";
import type { BoardItem, Point } from "./board";
import { smoothingStep } from "./stroke-path.ts";
export const MAX_STROKE_POINTS = 16384;
export const STROKE_MIME = "application/x-trilk-stroke";
const MAGIC = 0x32534242,
  FRAME_MAGIC = 0x32464242;
const FRAME_BYTES = 16384,
  FRAME_HEADER = 16,
  FRAME_PAYLOAD = FRAME_BYTES - FRAME_HEADER;
const finite = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e7;
const id = (v: unknown): v is string => typeof v === "string" && /^[\w-]{1,80}$/.test(v);
function distance2(p: Point, a: Point, b: Point) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    den = x * x + y * y;
  let t = den ? ((p[0] - a[0]) * x + (p[1] - a[1]) * y) / den : 0;
  t = Math.max(0, Math.min(1, t));
  return (p[0] - a[0] - x * t) ** 2 + (p[1] - a[1] - y * t) ** 2;
}
export function simplifyPoints(points: Point[], tolerance = 0.3, max = MAX_STROKE_POINTS): Point[] {
  if (points.length <= 2) return points.map((p) => [p[0], p[1], 0.5]);
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack = [0, points.length - 1];
  let budget = 1200000;
  while (stack.length) {
    const end = stack.pop()!,
      start = stack.pop()!;
    let far = tolerance * tolerance,
      index = -1;
    for (let i = start + 1; i < end; i++) {
      if (--budget < 0) {
        for (let j = start + 1; j < end; j++) keep[j] = 1;
        break;
      }
      const d = distance2(points[i], points[start], points[end]);
      if (d > far) {
        far = d;
        index = i;
      }
    }
    if (budget < 0) {
      while (stack.length) {
        const r = stack.pop()!,
          l = stack.pop()!;
        for (let j = l + 1; j < r; j++) keep[j] = 1;
      }
      break;
    }
    if (index >= 0) {
      keep[index] = 1;
      stack.push(start, index, index, end);
    }
  }
  let result = points.filter((_, i) => keep[i]);
  if (result.length > max) {
    const step = (result.length - 1) / (max - 1);
    result = Array.from({ length: max }, (_, i) => result[Math.round(i * step)]);
  }
  return result.map((p) => [p[0], p[1], 0.5]);
}
export function completeStroke(item: BoardItem, tolerance = 0.3): BoardItem {
  const points = simplifyPoints(item.points || [], tolerance);
  if (!points.length) throw Error("Пустой штрих");
  const first = points[0];
  return {
    ...item,
    x: item.x + first[0],
    y: item.y + first[1],
    pressure: false,
    points: points.map((p) => [Math.fround(p[0] - first[0]), Math.fround(p[1] - first[1]), 0.5]),
  };
}
export function encodeStroke(item: BoardItem): ArrayBuffer {
  const points = item.points;
  if (
    item.kind !== "stroke" ||
    !id(item.id) ||
    !points?.length ||
    points.length > MAX_STROKE_POINTS ||
    !finite(item.x) ||
    !finite(item.y) ||
    !finite(item.size) ||
    item.size < 1 ||
    item.size > 100 ||
    !/^#[\da-f]{6}$/i.test(item.color) ||
    points.some((p) => !finite(p[0]) || !finite(p[1]))
  )
    throw Error("Некорректный штрих");
  const meta = new TextEncoder().encode(
    JSON.stringify({
      id: item.id,
      previewGeneration: item.previewGeneration,
      previewBase: item.previewBase,
      commit: item.commit,
      created: item.created,
      x: item.x,
      y: item.y,
      color: item.color,
      size: item.size,
      calligraphy: usesCalligraphy(item) ? true : undefined,
      brush: item.brush === "highlighter" ? "highlighter" : item.brush === "dashed" ? "dashed" : "pen",
      smoothing: item.smoothing === undefined ? undefined : smoothingStep(item.smoothing),
    }),
  );
  const offset = 12 + Math.ceil(meta.length / 4) * 4,
    buffer = new ArrayBuffer(offset + points.length * 8),
    view = new DataView(buffer);
  view.setUint32(0, MAGIC, true);
  view.setUint32(4, meta.length, true);
  view.setUint32(8, points.length, true);
  new Uint8Array(buffer, 12, meta.length).set(meta);
  for (let i = 0; i < points.length; i++) {
    view.setFloat32(offset + i * 8, points[i][0], true);
    view.setFloat32(offset + i * 8 + 4, points[i][1], true);
  }
  return buffer;
}
export function decodeStroke(buffer: ArrayBuffer): BoardItem {
  if (buffer.byteLength < 20 || buffer.byteLength > MAX_STROKE_POINTS * 8 + 4096)
    throw Error("Некорректный размер штриха");
  const view = new DataView(buffer);
  if (view.getUint32(0, true) !== MAGIC) throw Error("Неизвестный формат");
  const metaLength = view.getUint32(4, true),
    count = view.getUint32(8, true),
    offset = 12 + Math.ceil(metaLength / 4) * 4;
  if (metaLength > 4096 || !count || count > MAX_STROKE_POINTS || offset + count * 8 !== buffer.byteLength)
    throw Error("Повреждённый штрих");
  const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, 12, metaLength)));
  if (
    !id(meta.id) ||
    (meta.commit !== undefined && !id(meta.commit)) ||
    !finite(meta.x) ||
    !finite(meta.y) ||
    !finite(meta.size) ||
    meta.size < 1 ||
    meta.size > 100 ||
    typeof meta.color !== "string" ||
    !/^#[\da-f]{6}$/i.test(meta.color)
  )
    throw Error("Некорректные параметры");
  const points: Point[] = [];
  for (let i = 0; i < count; i++) {
    const x = view.getFloat32(offset + i * 8, true),
      y = view.getFloat32(offset + i * 8 + 4, true);
    if (!finite(x) || !finite(y)) throw Error("Некорректные координаты");
    points.push([x, y, 0.5]);
  }
  return {
    id: meta.id,
    kind: "stroke",
    commit: meta.commit,
    ...(Number.isSafeInteger(meta.previewBase) && Number.isSafeInteger(meta.previewGeneration)
      ? { previewBase: meta.previewBase, previewGeneration: meta.previewGeneration }
      : {}),
    ...(Number.isSafeInteger(meta.created) && meta.created > 0 ? { created: meta.created } : {}),
    x: meta.x,
    y: meta.y,
    color: meta.color,
    size: meta.size,
    brush: meta.brush === "highlighter" ? "highlighter" : meta.brush === "dashed" ? "dashed" : "pen",
    ...(meta.smoothing === undefined ? {} : { smoothing: smoothingStep(meta.smoothing) }),
    ...(usesCalligraphy(meta) ? { calligraphy: true } : {}),
    pressure: false,
    points,
  };
}
export function strokeFrames(buffer: ArrayBuffer, transfer: number): ArrayBuffer[] {
  const bytes = new Uint8Array(buffer),
    count = Math.ceil(bytes.length / FRAME_PAYLOAD);
  return Array.from({ length: count }, (_, index) => {
    const payload = bytes.subarray(index * FRAME_PAYLOAD, (index + 1) * FRAME_PAYLOAD),
      frame = new ArrayBuffer(FRAME_HEADER + payload.length),
      v = new DataView(frame);
    v.setUint32(0, FRAME_MAGIC, true);
    v.setUint32(4, transfer, true);
    v.setUint16(8, index, true);
    v.setUint16(10, count, true);
    v.setUint32(12, bytes.length, true);
    new Uint8Array(frame, FRAME_HEADER).set(payload);
    return frame;
  });
}
export class StrokeAssembler {
  private pending = new Map<
    string,
    { data: Uint8Array; parts: Uint8Array; received: number; seen: number }
  >();
  private finished = new Map<string, number>();
  private allocated = 0;
  receive(peer: string, frame: ArrayBuffer, now = Date.now()): { item: BoardItem; transfer: number } | null {
    this.prune(now);
    if (frame.byteLength < FRAME_HEADER || frame.byteLength > FRAME_BYTES) return null;
    const v = new DataView(frame);
    if (v.getUint32(0, true) !== FRAME_MAGIC) return null;
    const transfer = v.getUint32(4, true),
      index = v.getUint16(8, true),
      count = v.getUint16(10, true),
      total = v.getUint32(12, true),
      key = peer + ":" + transfer;
    if (
      this.finished.has(key) ||
      !count ||
      index >= count ||
      total > MAX_STROKE_POINTS * 8 + 4096 ||
      total < 20 ||
      count !== Math.ceil(total / FRAME_PAYLOAD) ||
      frame.byteLength - FRAME_HEADER !== Math.min(FRAME_PAYLOAD, total - index * FRAME_PAYLOAD)
    )
      return null;
    let entry = this.pending.get(key);
    if (!entry) {
      if (this.pending.size >= 32 || this.allocated + total > 4194304) return null;
      entry = { data: new Uint8Array(total), parts: new Uint8Array(count), received: 0, seen: now };
      this.pending.set(key, entry);
      this.allocated += total;
    }
    if (entry.data.length !== total || entry.parts.length !== count) return null;
    if (!entry.parts[index]) {
      entry.data.set(new Uint8Array(frame, FRAME_HEADER), index * FRAME_PAYLOAD);
      entry.parts[index] = 1;
      entry.received++;
    }
    entry.seen = now;
    if (entry.received < count) return null;
    this.pending.delete(key);
    this.allocated -= total;
    this.finished.set(key, now);
    try {
      return { item: decodeStroke(entry.data.buffer as ArrayBuffer), transfer };
    } catch {
      return null;
    }
  }
  private prune(now: number) {
    for (const [key, p] of this.pending)
      if (now - p.seen > 15000) {
        this.pending.delete(key);
        this.allocated -= p.data.length;
      }
    for (const [key, t] of this.finished) if (now - t > 30000) this.finished.delete(key);
  }
  clear() {
    this.pending.clear();
    this.finished.clear();
    this.allocated = 0;
  }
}
