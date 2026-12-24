import type { BoardItem, Point } from "./board";
import type { RemoteItem } from "./board-document";
import { MAX_STROKE_POINTS } from "./stroke-codec.ts";

export const BOARD_WIRE = "application/x-trilk-v4";
export const MAX_BATCH_BYTES = 16 * 1024 * 1024;
export const JSON_LIMIT = 1024 * 1024;
export type Motion = { operationId: string; ids: string[]; dx: number; dy: number };
export type MotionPatch = { base: number; generation: number; moves: Motion[] };
const tag = 0x34594c53;
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
type Item = BoardItem | RemoteItem;

// A small JSON envelope followed by little-endian pairs. Legacy ink can contain
// full precision coordinates. Never round them or discard non-default pressure.
export function encodePacket(data: object, field: "items" | "upserts", items: Item[]): ArrayBuffer {
  const streams: { points: Point[]; width: number }[] = [];
  let bytes = 0;
  const headers = items.map((item) => {
    if (
      !("points" in item) ||
      item.kind !== "stroke" ||
      !item.points?.length ||
      item.points.some((p) => p[2] !== 0.5)
    )
      return item;
    const { points, ...header } = item;
    const width = points.every(([x, y]) => Math.fround(x) === x && Math.fround(y) === y) ? 4 : 8;
    streams.push({ points, width });
    bytes += points.length * 2 * width;
    return { ...header, wirePoints: points.length, wireWidth: width };
  });
  const json = encoder.encode(JSON.stringify({ ...data, [field]: headers }));
  const packet = new ArrayBuffer(8 + json.length + bytes);
  const view = new DataView(packet);
  view.setUint32(0, tag, true);
  view.setUint32(4, json.length, true);
  new Uint8Array(packet, 8, json.length).set(json);
  let offset = 8 + json.length;
  for (const { points, width } of streams)
    for (const point of points)
      for (let i = 0; i < 2; i++) {
        if (width === 4) view.setFloat32(offset, point[i], true);
        else view.setFloat64(offset, point[i], true);
        offset += width;
      }
  return packet;
}

export function decodePacket<T>(packet: ArrayBuffer, field: "items" | "upserts"): T {
  const view = new DataView(packet);
  if (view.byteLength < 8 || view.getUint32(0, true) !== tag) throw Error("Неизвестный формат");
  const count = view.getUint32(4, true);
  if (count > packet.byteLength - 8) throw Error("Неполный заголовок");
  const data = JSON.parse(decoder.decode(new Uint8Array(packet, 8, count)));
  if (!Array.isArray(data[field])) throw Error("Нет объектов");
  let offset = 8 + count,
    total = 0;
  for (const item of data[field]) {
    if (item.wirePoints === undefined) continue;
    const n = item.wirePoints,
      width = item.wireWidth;
    if (
      item.kind !== "stroke" ||
      !Number.isSafeInteger(n) ||
      n < 1 ||
      n > MAX_STROKE_POINTS ||
      (width !== 4 && width !== 8) ||
      offset + 2 * n * width > packet.byteLength ||
      (field === "upserts" && (total += n) > 200000)
    )
      throw Error("Повреждённые точки");
    const points: Point[] = [];
    for (let i = 0; i < n; i++) {
      const x = width === 4 ? view.getFloat32(offset, true) : view.getFloat64(offset, true);
      const y = width === 4 ? view.getFloat32(offset + width, true) : view.getFloat64(offset + width, true);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw Error("Некорректная точка");
      points.push([x, y, 0.5]);
      offset += 2 * width;
    }
    delete item.wirePoints;
    delete item.wireWidth;
    item.points = points;
  }
  if (offset !== packet.byteLength) throw Error("Лишние данные");
  return data;
}

export async function readSync<T>(r: Response): Promise<T> {
  if (r.headers.get("Content-Type")?.startsWith(BOARD_WIRE))
    return decodePacket<T>(await r.arrayBuffer(), "items");
  return r.json() as Promise<T>;
}

export async function readBounded(request: Request, limit: number) {
  const reader = request.body?.getReader();
  if (!reader) throw new SyntaxError();
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if ((length += value.length) > limit) {
        await reader.cancel();
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const out = new Uint8Array(length);
  let offset = 0;
  for (const c of chunks) {
    out.set(c, offset);
    offset += c.length;
  }
  return out.buffer;
}
