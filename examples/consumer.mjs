import { Character, bind, exportModel, render } from "live2d-model-sdk";
import { save } from "live2d-model-sdk/node";
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
const folder = process.argv[2] ?? "layers";
const layers = readdirSync(folder)
  .filter((n) => n.endsWith(".png"))
  .map((n) => ({ role: n.slice(0, -4), png: readFileSync(folder + "/" + n) }));
const doc = new Character(bind(layers)),
  id = doc.query({ role: "eye", side: "left" })[0].id;
const response = doc.request({
  op: "patch",
  base: doc.version,
  changes: [
    { op: "turn", options: { strategy: "styled" } },
    {
      op: "key",
      part: id,
      parameter: "ParamEyeROpen",
      value: 0.5,
      dx: 0,
      dy: 2,
    },
  ],
});
assert(response.ok);
const rig = Character.open(doc.save()).snapshot();
assert(render(rig, { ParamEyeROpen: 0.5 }).length > 100);
const out = exportModel(rig);
assert.equal(out.report.turn.strategy, "styled");
assert(out.report.parameters.some((p) => p.id === "ParamAngleY"));
await save("result", out);
assert.equal(readFileSync("result/model.moc3").toString("ascii", 0, 4), "MOC3");
console.log("consumer OK", out.report.bytes);
