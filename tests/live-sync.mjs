import assert from "node:assert/strict";
import { RemoteInk } from "../lib/realtime.ts";
import { DragLayer } from "../lib/board-preview.ts";
import { encodeStroke, strokeFrames } from "../lib/stroke-codec.ts";
import { joinedShapePath } from "../lib/shape-recognition.ts";
import {
  cleanGeometry,
  curveIntersections,
  makeGeometry,
  resolveGeometry,
  geometryHit,
} from "../lib/geometry.ts";
import { startRoomSession } from "../lib/room-session.ts";

const item = {
  id: "abc",
  commit: "commit",
  kind: "stroke",
  x: 2,
  y: 4,
  size: 2,
  color: "#000000",
  points: [
    [0, 0, 0.5],
    [10, 0, 0.5],
  ],
};
const packet = { ...item, previewBase: 20, previewGeneration: 2 };
const ink = new RemoteInk();
const frame = (i, seq) => strokeFrames(encodeStroke(i), seq)[0];
ink.setDocument(2, 20);
assert.ok(ink.receiveFrame("writer", frame(packet, 1)));
assert.ok(ink.has(item.id));
ink.setDocument(2, 21);
assert.equal(ink.has(item.id), false);
assert.equal(ink.receiveFrame("writer", frame(packet, 2)), null);
assert.equal(
  ink.receiveFrame("writer", frame({ ...packet, previewGeneration: 1, previewBase: 22 }, 3)),
  null,
);
assert.equal(ink.receiveFrame("writer", frame(item, 4)), null);
const layer = new DragLayer();
const drag = { type: "drag", ids: [item.id], base: 20, generation: 2, dx: 7, dy: 3, seq: 1 };
const actual = new Map([[item.id, item]]);
assert.equal(layer.update("writer", drag, 19, 2, 0), false);
assert.ok(layer.update("writer", drag, 20, 2, 0));
assert.equal(layer.project(actual, () => true).get(item.id).x, 9);
assert.equal(layer.project(actual, () => false).get(item.id).x, 2);
assert.equal(actual.get(item.id).x, 2);
assert.ok(layer.prune(20, 2, 451));
assert.equal(
  layer.project(actual, () => true),
  actual,
);
assert.equal(joinedShapePath([item, { ...item, calligraphy: true }], 5), null);
console.log("PASS · Stale, unversioned and expired previews, unchanged originals, mixed pen styles");

const ellipse = makeGeometry("ellipse", [0, 0], [200, 100]);
const line = makeGeometry("segment", [-40, 50], [240, 50]);
const shapes = new Map([
  [ellipse.id, ellipse],
  [line.id, line],
]);
const crossings = () => curveIntersections([{ itemId: ellipse.id }, { itemId: line.id, edge: 0 }], shapes);
const round = (points) => points.map((p) => p.map((x) => Math.round(x * 1000) / 1000 + 0));
assert.deepEqual(round(crossings()), [
  [0, 50],
  [200, 50],
]);
ellipse.geometry.handles = [
  [100, 50],
  [100, 150],
  [50, 50],
];
assert.deepEqual(round(crossings()), [
  [50, 50],
  [150, 50],
]);
assert.ok(geometryHit({ ...ellipse, fill: "#000000" }, [100, 105], shapes, 0));
assert.equal(geometryHit({ ...ellipse, fill: "#000000" }, [160, 50], shapes, 0), false);
const circle = makeGeometry("circle", [10, 10], [110, 10]);
shapes.set(circle.id, circle);
for (const type of ["radius", "diameter"]) {
  const geometry = cleanGeometry({
    type,
    parents: [{ itemId: circle.id }],
    handles: [[100, 0]],
    relativeDirection: true,
  });
  const mark = { ...makeGeometry(type, [0, 0], [0, 0]), geometry };
  const a = resolveGeometry(mark, shapes).vertices;
  shapes.set(circle.id, { ...circle, y: circle.y + 100 });
  const b = resolveGeometry(mark, shapes).vertices;
  assert.deepEqual(round(b), round(a.map(([x, y]) => [x, y + 100])));
  shapes.set(circle.id, circle);
}
console.log("PASS · Rotated ellipse intersections and fill, translated radius and diameter");

// Simulate a push overtaking an old response, then a dropped socket message.
const requests = [];
const previous = {
  document: globalThis.document,
  fetch: globalThis.fetch,
  WebSocket: globalThis.WebSocket,
  location: globalThis.location,
};
let cursor = -1;
const sockets = [];
const received = [];
try {
  globalThis.document = new EventTarget();
  globalThis.location = { href: "http://localhost/" };
  globalThis.WebSocket = class {
    constructor() {
      sockets.push(this);
    }
    readyState = 1;
    close() {
      this.readyState = 3;
    }
  };
  globalThis.fetch = async (_, options) =>
    new Promise((resolve) =>
      requests.push({
        body: JSON.parse(options.body),
        reply: (d) => resolve(Response.json(d)),
      }),
    );
  const response = (revision) => ({
    room: { id: "room", generation: 0, revision },
    items: [],
    full: false,
    base: revision - 1,
    protocol: 4,
    events: true,
  });
  const session = startRoomSession({
    room: "room",
    state: () => ({ client: "one", name: "test", cursor, generation: 0 }),
    users: () => ({ count: 1, linking: false }),
    capture: () => (d) => {
      received.push(d.room.revision);
      cursor = d.room.revision;
      return true;
    },
    receive: async () => {},
    presence() {},
    status() {},
    missing() {},
    expired() {},
    reset() {
      cursor = -1;
    },
  });
  try {
    const flush = () => new Promise((r) => setImmediate(r));
    requests.shift().reply({ ...response(2), full: true });
    await flush();
    const [ws] = sockets;
    ws.onopen();
    const slow = requests.shift();
    assert.equal(slow.body.cursor, 2);
    const push = (rev) =>
      ws.onmessage({ data: new TextEncoder().encode(JSON.stringify(response(rev))).buffer });
    push(3);
    push(3);
    slow.reply(response(2));
    await flush();
    assert.deepEqual(received, [2, 3]);
    push(5);
    const gap = requests.shift();
    assert.equal(gap.body.cursor, 3);
    gap.reply(response(5));
    await flush();
    document.dispatchEvent(new Event("visibilitychange"));
    const resumed = requests.shift();
    assert.equal(resumed.body.cursor, 5);
    resumed.reply(response(5));
    await flush();
    assert.equal(cursor, 5);
  } finally {
    session.dispose();
  }
} finally {
  Object.assign(globalThis, previous);
}
console.log("PASS · Overtaken HTTP response, duplicate push, gap recovery and current cursor on focus");
