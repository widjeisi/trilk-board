import assert from "node:assert/strict";
import { traceCalligraphy, CALLIGRAPHY_NIB, usesCalligraphy } from "../lib/calligraphy.ts";
import { drawStroke } from "../lib/board.ts";
import { traceStroke } from "../lib/stroke-path.ts";
import { completeStroke, encodeStroke, decodeStroke, strokeFrames } from "../lib/stroke-codec.ts";
import { RemoteInk } from "../lib/realtime.ts";
const style = {
  id: "calligraphic-stroke",
  commit: "calligraphy-v1",
  kind: "stroke",
  x: 20,
  y: 40,
  color: "#2d50ff",
  size: 10,
  brush: "pen",
  calligraphy: true,
  smoothing: 5,
};
const points = Array.from({ length: 180 }, (_, n) => [n * 0.7, Math.sin(n / 16) * 30, n % 2]);
const commands = (trace, p) => {
  const result = [];
  trace(
    {
      moveTo(...v) {
        result.push(["M", ...v]);
      },
      bezierCurveTo(...v) {
        result.push(["C", ...v]);
      },
    },
    p,
    5,
  );
  return result;
};
const { a, b, c, d, ratio } = CALLIGRAPHY_NIB,
  toWorld = (x, y) => [a * x + c * y, b * x + d * y];
const normal = commands(traceStroke, points),
  inverse = commands(traceCalligraphy, points);
assert.equal(inverse.length, normal.length);
for (let n = 0; n < normal.length; n++)
  for (let j = 1; j < normal[n].length; j += 2) {
    const xy = toWorld(inverse[n][j], inverse[n][j + 1]);
    assert.ok(Math.abs(xy[0] - normal[n][j]) < 1e-8);
    assert.ok(Math.abs(xy[1] - normal[n][j + 1]) < 1e-8);
  }
assert.equal(usesCalligraphy({}), false);
assert.equal(usesCalligraphy(style), true);
assert.equal(usesCalligraphy({ ...style, brush: "highlighter" }), false);
assert.equal(usesCalligraphy({ ...style, brush: "dashed" }), false);
const item = completeStroke({ ...style, points }, 0.15),
  packed = encodeStroke(item),
  decoded = decodeStroke(packed);
assert.equal(decoded.calligraphy, true);
assert.equal(decoded.pressure, false);
assert.equal(decoded.size, 10);
assert.equal(decoded.color, style.color);
assert.ok(decoded.points.every((p) => p[2] === 0.5));
assert.ok(
  packed.byteLength - encodeStroke({ ...item, calligraphy: false }).byteLength <= 24,
  "One tiny flag, no new point data",
);
assert.equal(decodeStroke(encodeStroke({ ...item, calligraphy: false })).calligraphy, undefined);
assert.equal(decodeStroke(encodeStroke({ ...item, brush: "highlighter" })).calligraphy, undefined);
const incoming = new RemoteInk();
for (const frame of strokeFrames(packed, 123)) incoming.receiveFrame("other-device", frame);
assert.equal(incoming.values()[0].calligraphy, true, "Complete peer transfer preserves the style");
let transforms = 0,
  additions = 0;
class RecordingPath {
  constructor(previous) {
    this.commands = previous ? [...previous.commands] : [];
  }
  moveTo(...v) {
    this.commands.push(["M", ...v]);
  }
  bezierCurveTo(...v) {
    this.commands.push(["C", ...v]);
  }
  addPath(path, m) {
    additions++;
    for (const command of path.commands) {
      const transformed = [command[0]];
      for (let n = 1; n < command.length; n += 2) {
        const x = command[n],
          y = command[n + 1];
        transformed.push(m.a * x + m.c * y + (m.e || 0), m.b * x + m.d * y + (m.f || 0));
      }
      this.commands.push(transformed);
    }
  }
}
globalThis.Path2D = RecordingPath;
function render(item) {
  let result;
  const calls = [];
  const ctx = {
    save() {},
    restore() {},
    translate(...v) {
      calls.push(["translate", ...v]);
    },
    transform(...v) {
      transforms++;
      calls.push(["transform", ...v]);
    },
    beginPath() {},
    arc(...v) {
      calls.push(["dot", ...v]);
    },
    fill() {
      calls.push(["fill"]);
    },
    moveTo() {},
    bezierCurveTo() {},
    setLineDash() {},
    stroke(path) {
      result = path;
      calls.push(["stroke", this.lineWidth, this.strokeStyle, this.globalAlpha]);
    },
  };
  drawStroke(ctx, item, 0.7);
  return { result, calls };
}
const first = render(item),
  count = additions,
  again = render(item);
assert.equal(first.result, again.result, "Completed nib path is cached");
assert.equal(additions, count, "Repeated redraw/export does not transform the path again");
assert.deepEqual(
  render({ ...item, pressure: true, points: item.points.map((p) => [p[0], p[1], 1]) }).calls,
  first.calls,
  "Pressure does not affect calligraphy",
);
// Measure the projected diameter of the actual transformation passed to Canvas.
const [, xx, yx, xyScale, yy] = first.calls.find(([name]) => name === "transform");
const thickness = first.calls.find(([name]) => name === "stroke")[1];
assert.equal(thickness, style.size);
const renderedWidth = (angle) => {
  const nx = -Math.sin(angle),
    ny = Math.cos(angle);
  return thickness * Math.hypot(nx * xx + ny * yx, nx * xyScale + ny * yy);
};
assert.ok(Math.abs(renderedWidth(-Math.PI / 4) - style.size * ratio) < 1e-8);
assert.ok(Math.abs(renderedWidth(Math.PI / 4) - style.size) < 1e-8);
for (let angle = 0; angle < Math.PI * 2; angle += 0.05) {
  const width = renderedWidth(angle);
  assert.ok(width >= style.size * ratio - 1e-9 && width <= style.size + 1e-9);
}
const savedGeometry = first.result.commands,
  reference = commands(traceCalligraphy, item.points);
assert.equal(savedGeometry.length, reference.length);
for (let n = 0; n < reference.length; n++)
  for (let j = 1; j < reference[n].length; j++)
    assert.ok(
      Math.abs(savedGeometry[n][j] - reference[n][j]) < 1e-8,
      "Cached and fallback/export centreline agree",
    );
const dot = render({ ...style, points: [[17, 23, 0.9]] }),
  xy = toWorld(dot.calls.find((c) => c[0] === "dot")[1], dot.calls.find((c) => c[0] === "dot")[2]);
assert.ok(Math.abs(xy[0] - 17) < 1e-9 && Math.abs(xy[1] - 23) < 1e-9);
assert.equal(dot.calls.find((c) => c[0] === "dot")[3], 5);
const transformCount = transforms;
render({ ...item, calligraphy: false });
assert.equal(transforms, transformCount, "Off uses the original fixed-width renderer");
console.log(
  "PASS: 4.5× nib contrast, exact original centreline, pressure independence, bounded width, normal/marker isolation, tiny binary flag, complete peer transfer, cached paths and matching fallback/PNG geometry.",
);
