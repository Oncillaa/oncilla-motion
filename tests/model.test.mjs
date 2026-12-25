import test from "node:test";
import assert from "node:assert/strict";
import { templates } from "../src/templates.mjs";
import {
  normalize,
  easing,
  upsert,
  keyAt,
  valueAt,
  removeKey,
  resizeTime,
  resizeCanvas,
  createLayer,
  snapTime,
  stepTime,
  editRate,
  EDIT_RATES,
  neighborKey,
} from "../src/model.mjs";
import { rasterInfo } from "../src/raster.mjs";
for (const [i, t] of templates.entries())
  test("example " + (i + 1) + " validates and roundtrips", () => {
    const p = t();
    assert.deepEqual(normalize(JSON.parse(JSON.stringify(p))), p);
    assert.equal(new Set(p.layers.map((x) => x.id)).size, p.layers.length);
  });
test("ease endpoints and interpolation", () => {
  for (const t of ["hold", "linear", "smooth", "in", "out"]) {
    assert.equal(easing(t, 0), 0);
    assert.equal(easing(t, 1), 1);
  }
  const l = createLayer();
  l.keys[0].ease = "linear";
  upsert(l, 2, { x: 880, rotation: 90 });
  assert.equal(valueAt(l, 1).x, 680);
  assert.equal(valueAt(l, 1).rotation, 45);
  assert.equal(valueAt(l, 9).x, 880);
  assert.equal(valueAt(l, -1).x, 480);
});
test("one frame, update and deletion rules", () => {
  let l = createLayer();
  upsert(l, 1, { x: 23 });
  upsert(l, 1, { y: 42 });
  assert.equal(l.keys.length, 2);
  assert.equal(keyAt(l, 1).x, 23);
  assert.equal(removeKey(l, 0), true);
  assert.equal(removeKey(l, 1), false);
});
test("resize timeline preserves endpoint and order", () => {
  const p = templates[0]();
  resizeTime(p, 1);
  assert.equal(p.layers[0].keys.at(-1).time, 1);
  assert.deepEqual(normalize(p), p);
});
test("resize stage transforms and roundtrip", () => {
  const p = templates[0](),
    l = p.layers[0],
    x = l.keys[0].x;
  resizeCanvas(p, 720, 1280);
  assert.ok(Math.abs(l.keys[0].x - (x * 720) / 1280) < 0.001);
  assert.doesNotThrow(() => normalize(p));
});
test("reject hostile, excessive and malformed project inputs", () => {
  for (const f of [
    (p) => (p.version = 9),
    (p) => (p.width = 999999),
    (p) => (p.duration = Infinity),
    (p) => p.layers.push(p.layers[0]),
    (p) => (p.layers[0].keys[0].x = NaN),
    (p) => p.layers[0].keys.push({ ...p.layers[0].keys[0] }),
    (p) => (p.layers[0].id = "a/<img"),
    (p) => (p.layers[0].type = "script"),
    (p) => {
      p.layers[0].type = "image";
      p.layers[0].src = "https://invalid.invalid/no.png";
    },
    (p) => {
      p.layers[0].type = "image";
      p.layers[0].src = "data:image/svg+xml;base64,c2NyaXB0";
    },
  ]) {
    const p = templates[0]();
    f(p);
    assert.throws(() => normalize(p));
  }
});
test("normalization strips arbitrary metadata and clamps extreme transforms", () => {
  const p = templates[0]();
  p.private = "do not keep";
  p.layers[0].keys[0].opacity = 3;
  const v = normalize(p);
  assert.ok(!("private" in v));
  assert.equal(v.layers[0].keys[0].opacity, 1);
});
test("PNG header validates max dimensions ahead of decoding", () => {
  const b = Buffer.from(
    "89504e470d0a1a0a0000000d494844520000004000000030080200000000000000",
    "hex",
  );
  assert.deepEqual(rasterInfo(b), { width: 64, height: 48, mime: "image/png" });
  b[16] = 255;
  assert.throws(() => rasterInfo(b));
});
test("JPEG and WebP headers validate; unsupported input rejected", () => {
  const b = Buffer.from("ffd8ffc0000b08002000300300000000ff", "hex");
  assert.deepEqual(rasterInfo(b), {
    width: 48,
    height: 32,
    mime: "image/jpeg",
  });
  let w = Buffer.alloc(30);
  w.write("RIFF", 0);
  w.write("WEBPVP8X", 8);
  w[24] = 39;
  w[27] = 59;
  assert.deepEqual(rasterInfo(w), {
    width: 40,
    height: 60,
    mime: "image/webp",
  });
  assert.throws(() => rasterInfo(Buffer.from("<svg></svg>")));
});
test("retime moves a single key without collision or dupe", async () => {
  const { moveKey } = await import("../src/model.mjs");
  const l = templates[0]().layers[0];
  assert.equal(moveKey(l, 0, 2.2, 4), false);
  assert.equal(moveKey(l, 0, 7, 4), false);
  assert.equal(moveKey(l, 0, 0.4, 4), true);
  assert.equal(keyAt(l, 0.4).time, 0.4);
});

test("exact key boundaries expose the outgoing curve, including a hold", () => {
  const l = createLayer();
  l.keys[0].ease = "hold";
  upsert(l, 1, { x: 880, ease: "out" });
  upsert(l, 2, { x: 680, ease: "in" });
  assert.equal(valueAt(l, 0.999).x, 480);
  assert.equal(valueAt(l, 1).x, 880);
  assert.equal(valueAt(l, 1).ease, "out");
  assert.equal(valueAt(l, 1.001).ease, "out");
  assert.equal(valueAt(l, 2).ease, "in");
});
test("frame stepping uses integer indices without cumulative drift", () => {
  for (const fps of EDIT_RATES) {
    let t = 0;
    for (let frame = 1; frame <= fps * 6; frame++) {
      t = stepTime(t, 6, fps, 1);
      assert.equal(t, Math.round(frame / fps * 1000) / 1000);
    }
    assert.equal(t, 6);
    for (let frame = fps * 6 - 1; frame >= 0; frame--) {
      t = stepTime(t, 6, fps, -1);
      assert.equal(t, Math.round(frame / fps * 1000) / 1000);
    }
    assert.equal(t, 0);
  }
});
test("off-grid playhead moves to the adjacent grid line and partial end", () => {
  assert.equal(stepTime(1.021, 4, 30, 1), 1.033);
  assert.equal(stepTime(1.021, 4, 30, -1), 1);
  assert.equal(stepTime(1, 1.015, 30, 1), 1.015);
  assert.equal(stepTime(1.015, 1.015, 30, -1), 1);
  assert.equal(stepTime(0, 4, 30, -1), 0);
  assert.equal(stepTime(4, 4, 30, 1), 4);
});
test("optional snap uses the nearest mark and preserves the partial endpoint", () => {
  assert.equal(editRate(NaN), 30);
  assert.equal(editRate(300), 30);
  assert.equal(snapTime(1.155, 4, 8), 1.125);
  assert.equal(snapTime(1.16, 4, 24), 1.167);
  assert.equal(snapTime(1.014, 1.015, 30), 1.015);
  assert.equal(snapTime(-2, 4, 30), 0);
  assert.equal(snapTime(9, 4, 30), 4);
});
test("neighbor key navigation is strict and stays in the selected layer", () => {
  const l = createLayer();
  for (const t of [0.033, 0.034, 2.155]) upsert(l, t);
  assert.equal(neighborKey(l, 0.033, 1).time, 0.034);
  assert.equal(neighborKey(l, 0.033, -1).time, 0);
  assert.equal(neighborKey(l, 0.0335, 1).time, 2.155);
  assert.equal(neighborKey(l, 0, -1), null);
  assert.equal(neighborKey(l, 3, 1), null);
  assert.equal(neighborKey(undefined, 0, 1), null);
});

test("animated WebP and PNG headers are rejected before the browser decodes them", () => {
  const w = Buffer.alloc(30);
  w.write("RIFF", 0);
  w.write("WEBPVP8X", 8);
  w[20] = 2;
  assert.throws(() => rasterInfo(w));
  const p = Buffer.alloc(45);
  p.writeUInt32BE(0x89504e47, 0);
  p.write("IHDR", 12);
  p.writeUInt32BE(13, 8);
  p.writeUInt32BE(16, 16);
  p.writeUInt32BE(16, 20);
  p.write("acTL", 37);
  assert.throws(() => rasterInfo(p));
});
