import {
  bind,
  withTurn,
  render,
  evaluate,
  exportModel,
  type Rig,
  type Pose,
} from "../src/index.ts";
import { save } from "../src/node.ts";
import { verify } from "../tests/reader.ts";
import { custom, robot, hasLocalLayers } from "./fixtures.ts";
import { mkdirSync, writeFileSync } from "node:fs";
import { encode, decode } from "fast-png";
import assert from "node:assert/strict";
const pose = (x: number, y: number, l = 1, r = 1, o = 0, form = 0) => ({
  ParamAngleX: x,
  ParamAngleY: y,
  ParamEyeLOpen: l,
  ParamEyeROpen: r,
  ParamMouthOpenY: o,
  ParamMouthForm: form,
});
const cases = [
  pose(0, 0),
  pose(-30, 0),
  pose(30, 0),
  pose(0, -30),
  pose(30, -30, 0, 0, 1),
  pose(-24, -18, 0.15, 0.85, 0.7, -0.8),
];
let seed = 173;
const rand = () =>
  (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
const stress = Array.from({ length: 128 }, () =>
  pose(
    rand() * 60 - 30,
    rand() * 60 - 30,
    rand(),
    rand(),
    rand(),
    2 * rand() - 1,
  ),
);
for (const x of [-30, 0, 30])
  for (const y of [-30, 0, 30])
    for (const v of [0, 0.001, 0.01, 0.019, 0.02, 0.1, 0.25, 1])
      for (const form of [-1, 0, 1]) stress.push(pose(x, y, v, v, 1, form));
function metrics(base: Rig, rig: Rig) {
  const neutral = evaluate(base.model, {}),
    frame = (p: Pose) => evaluate(rig.model, p);
  assert.deepEqual(frame({}), neutral);
  const left = frame(pose(-0.00001, -30)),
    right = frame(pose(0.00001, -30));
  let seam = 0,
    flips = 0,
    flipped = 0,
    min = Infinity;
  for (const [id, { xy }] of left)
    for (let i = 0; i < xy.length; i++)
      seam = Math.max(seam, Math.abs(xy[i] - right.get(id)!.xy[i]));
  const ms: number[] = [];
  for (const p of stress) {
    const start = performance.now(),
      f = frame(p);
    ms.push(performance.now() - start);
    let bad = false;
    for (const part of rig.model.parts) {
      const t = part.mesh!.indices,
        orig = neutral.get(part.id)!.xy,
        xy = f.get(part.id)!.xy;
      for (let z = 0; z < t.length; z += 3) {
        const i = 2 * t[z],
          j = 2 * t[z + 1],
          k = 2 * t[z + 2],
          det = (a: Float32Array) =>
            (a[j] - a[i]) * (a[k + 1] - a[i + 1]) -
            (a[j + 1] - a[i + 1]) * (a[k] - a[i]);
        const ratio = det(xy) / det(orig);
        assert(Number.isFinite(ratio));
        min = Math.min(min, ratio);
        if (ratio < 0) {
          bad = true;
          flips++;
        }
      }
    }
    if (bad) flipped++;
  }
  ms.sort((a, b) => a - b);
  return { seam, flips, flipped, min, median: ms[172], p95: ms[326] };
}
for (const fixture of hasLocalLayers ? [robot, custom] : [robot]) {
  const base = bind(fixture()),
    name = fixture.name,
    dir = "out/turn/" + name;
  mkdirSync(dir, { recursive: true });
  const results = [];
  const { width: w, height: h } = base.model.canvas,
    tw = 300,
    th = Math.round((h * tw) / w),
    width = tw * cases.length,
    height = th * 3,
    data = new Uint8Array(width * height * 4).fill(255);
  for (const [row, strategy] of (["iki", "styled", "tps"] as const).entries()) {
    const rig = withTurn(base, { strategy }),
      stats = metrics(base, rig);
    for (const [col, p] of cases.entries()) {
      const im = decode(render(rig, p));
      for (let y = 0; y < th; y++)
        for (let x = 0; x < tw; x++) {
          const i =
              (Math.floor((y * h) / th) * w + Math.floor((x * w) / tw)) * 4,
            j = ((row * th + y) * width + col * tw + x) * 4;
          for (let c = 0; c < 3; c++)
            data[j + c] = 255 + ((im.data[i + c] - 255) * im.data[i + 3]) / 255;
        }
    }
    const start = performance.now(),
      output = exportModel(rig, {
        parameters: [
          "ParamAngleX",
          "ParamAngleY",
          "ParamEyeLOpen",
          "ParamEyeROpen",
          "ParamMouthOpenY",
        ],
      }),
      exportMs = performance.now() - start;
    await save(dir + "/" + strategy, output);
    const read = verify(
      rig,
      (n) => output.files[n as keyof typeof output.files],
      128,
    );
    const item = {
      name,
      strategy,
      ...stats,
      exportMs,
      bytes: output.report.bytes,
      ...read,
    };
    console.log(item);
    results.push(item);
    writeFileSync(dir + "/metrics.json", JSON.stringify(results, null, 2));
    writeFileSync(
      dir + "/compare.png",
      encode({ data, width, height, channels: 4 }),
    );
  }
}
