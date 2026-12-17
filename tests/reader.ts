import {
  parseMoc3Document,
  moc3SectionStrings,
} from "../node_modules/@doki-land/live2d-renderer/src/moc/moc3-reader.ts";
import {
  moc3DocumentToProgram,
  moc3ArtMeshIndicesInProgramOrder,
} from "../node_modules/@doki-land/live2d-renderer/src/moc/moc3-to-program.ts";
import { decode } from "fast-png";
import assert from "node:assert/strict";
import { evaluate, type Rig, type Pose } from "../src/index.ts";
export function reader(rig: Rig, read: (n: string) => Uint8Array) {
  const model = rig.model,
    files = JSON.parse(
      new TextDecoder().decode(read("model.model3.json")),
    ).FileReferences;
  const tex = decode(read(files.Textures[0]));
  assert.equal(tex.channels, 4);
  const doc = parseMoc3Document(Uint8Array.from(read(files.Moc)).buffer),
    ids = moc3SectionStrings(doc, "art_mesh.ids"),
    names = moc3SectionStrings(doc, "parameter.ids");
  const axes = names.map((k) => model.parameters.find((q) => q.id === k)!),
    parts = model.parts.slice().sort((a, b) => a.order - b.order);
  function pose(values: Pose) {
    const getParamByIndex = (i: number) => values[names[i]] ?? axes[i].default;
    const program = moc3DocumentToProgram(doc, { getParamByIndex }),
      order = moc3ArtMeshIndicesInProgramOrder(doc, getParamByIndex);
    assert.equal(program.drawables.length, parts.length);
    return program.drawables.map((d, i) => ({
      id: ids[order[i]],
      alpha: d.opacity,
      xy: d.positions.map(
        (v, k) => (v * (k % 2 ? model.canvas.height : model.canvas.width)) / 2,
      ),
      uvs: d.uvs,
      tri: d.indices,
      masks: d.maskIndices.map((j) => ids[order[j]]),
    }));
  }
  return { pose, axes, parts, model };
}
export function verify(rig: Rig, read: (n: string) => Uint8Array, runs = 128) {
  const { pose, axes, parts, model } = reader(rig, read);
  const base = pose({}),
    motion: Record<string, number> = {};
  let masks = 0,
    vertices = 0;
  for (const [i, d] of base.entries()) {
    assert.equal(d.id, parts[i].id);
    assert.deepEqual(d.masks, parts[i].clip?.masks ?? []);
    masks += d.masks.length;
    vertices += d.xy.length / 2;
    assert(d.uvs.every((v) => v >= 0 && v <= 1));
    assert(d.tri.every((v) => v < d.xy.length / 2));
  }
  for (const a of axes) {
    let max = 0;
    for (const v of [a.min, a.max])
      for (const [i, d] of pose({ [a.id]: v }).entries()) {
        for (let k = 0; k < d.xy.length; k += 2)
          max = Math.max(
            max,
            Math.hypot(
              d.xy[k] - base[i].xy[k],
              d.xy[k + 1] - base[i].xy[k + 1],
            ),
          );
      }
    motion[a.id] = max;
  }
  let seed = 1234,
    total = 0,
    count = 0,
    max = 0,
    alpha = 0,
    worst = "";
  const rand = () =>
    (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let i = 0; i < runs; i++) {
    const values = Object.fromEntries(
      axes.map((a) => [a.id, a.min + rand() * (a.max - a.min)]),
    );
    const ref = evaluate(model, values);
    for (const d of pose(values)) {
      const f = ref.get(d.id)!;
      assert.equal(f.xy.length, d.xy.length);
      alpha = Math.max(alpha, Math.abs(f.alpha - d.alpha));
      for (let k = 0; k < d.xy.length; k += 2) {
        const e = Math.hypot(d.xy[k] - f.xy[k], d.xy[k + 1] - f.xy[k + 1]);
        total += e * e;
        count++;
        if (e > max) {
          worst = d.id;
          max = e;
        }
      }
    }
  }
  return {
    motion,
    vertices,
    masks,
    runs,
    rmse: Math.sqrt(total / count),
    max,
    alpha,
    worst,
  };
}
