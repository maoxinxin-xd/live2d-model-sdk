import fs from "node:fs";
import assert from "node:assert/strict";
import {
  Character,
  bind,
  compare,
  exportModel,
  evaluate,
} from "../src/index.ts";
import { save } from "../src/node.ts";
import { custom, hasLocalLayers, robot } from "./fixtures.ts";
import {
  parseMoc3Document,
  moc3SectionStrings,
} from "../node_modules/@doki-land/live2d-renderer/src/moc/moc3-reader.ts";
import {
  moc3DocumentToProgram,
  moc3ArtMeshIndicesInProgramOrder,
} from "../node_modules/@doki-land/live2d-renderer/src/moc/moc3-to-program.ts";
const real = hasLocalLayers,
  doc = new Character(bind(real ? custom() : robot())),
  before = doc.snapshot();
const role = real ? "lash" : "eye",
  id = doc.query({ role, side: "left" })[0].id,
  right = doc.query({ role, side: "right" })[0].id;
const parameter = doc
  .inspect(id, ["keys"])
  .warps!.flatMap((s) => s.warps ?? [])
  .find((w) => w.parameter.endsWith("Open"))!.parameter;
const patch = {
  op: "patch",
  base: 0,
  changes: [{ op: "key", part: id, parameter, value: 0.5, dx: 0, dy: 2 }],
} as const;
const cmd = JSON.parse(JSON.stringify(patch)),
  response = doc.request(cmd);
assert(response.ok);
assert(!doc.request(cmd).ok);
const raw = doc.save();
assert(
  !doc.request({
    op: "patch",
    base: 1,
    changes: [
      { op: "set", part: id, field: "opacity", value: 0.8 },
      { op: "shift", part: id, vertices: [99999], dx: 1, dy: 0 },
    ],
  }).ok,
);
assert.equal(doc.save(), raw);
const dir = "out/edit";
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(dir + "/character.json", raw);
fs.writeFileSync(dir + "/command.json", JSON.stringify(cmd, null, 2));
const reopened = Character.open(
  fs.readFileSync(dir + "/character.json", "utf8"),
);
reopened.change({ op: "undo", base: 1 });
assert.deepEqual(reopened.snapshot(), before);
reopened.change({ op: "redo", base: 2 });
const after = reopened.snapshot();
assert.deepEqual(after, doc.snapshot());
const pose = { [parameter]: 0.5 };
const crop = real
  ? { x: 525, y: 453, width: 233, height: 196 }
  : { x: 230, y: 70, width: 150, height: 120 };
const comp = compare(before, after, pose, crop);
assert(comp.changed > 0);
fs.writeFileSync(dir + "/compare.png", comp.png);
function read(path: string) {
  const doc = parseMoc3Document(
      Uint8Array.from(fs.readFileSync(path + "/model.moc3")).buffer,
    ),
    ids = moc3SectionStrings(doc, "art_mesh.ids"),
    p = moc3DocumentToProgram(doc).parameters;
  return (value: number) => {
    const getParamByIndex = (i: number) =>
      p[i].id === parameter ? value : p[i].defaultValue;
    const order = moc3ArtMeshIndicesInProgramOrder(doc, getParamByIndex);
    const draws = moc3DocumentToProgram(doc, { getParamByIndex }).drawables;
    return new Map(
      draws.map((d, i) => [
        ids[order[i]],
        d.positions.map(
          (v, j) =>
            (v * (j % 2 ? -doc.canvas.canvasHeight : doc.canvas.canvasWidth)) /
            2,
        ),
      ]),
    );
  };
}
for (const [name, r] of [
  ["before", before],
  ["after", after],
] as const)
  await save(dir + "/" + name, exportModel(r));
const pre = read(dir + "/before"),
  post = read(dir + "/after");
const metrics = [];
for (const v of [0, 0.5, 1]) {
  const a = pre(v),
    b = post(v),
    old = evaluate(before.model, { [parameter]: v }),
    now = evaluate(after.model, { [parameter]: v });
  let min = Infinity,
    max = -Infinity,
    other = 0;
  for (const [key, xy] of a)
    for (let k = 0; k < xy.length; k++) {
      const d = b.get(key)![k] - xy[k],
        expected = key === id && v === 0.5 && k % 2 ? 2 : 0;
      assert(Math.abs(d - expected) < 0.001);
      assert(
        Math.abs(now.get(key)!.xy[k] - old.get(key)!.xy[k] + expected) < 0.001,
      );
      if (key === id && k % 2) {
        min = Math.min(min, d);
        max = Math.max(max, d);
      } else other = Math.max(other, Math.abs(d));
    }
  metrics.push({ v, min, max, other });
}
const result = { id, right, parameter, changedPixels: comp.changed, metrics };
fs.writeFileSync(dir + "/result.json", JSON.stringify(result, null, 2));
console.log(result);
