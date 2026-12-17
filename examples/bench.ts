import fs from "node:fs";
import { bind, exportModel, fromIki } from "../src/index.ts";
import { save } from "../src/node.ts";
import { verify } from "../tests/reader.ts";
import { custom, hasLocalLayers, robot, four, extended } from "./fixtures.ts";
const results = [];
const fixtures = hasLocalLayers ? [robot, custom] : [robot];
for (const f of fixtures) {
  const layers = f(),
    start = performance.now(),
    r = bind(layers),
    bindMs = performance.now() - start;
  for (const params of [four, extended]) {
    const rig = fromIki(JSON.parse(JSON.stringify(r.model)), r.images);
    const t = performance.now();
    const parameters = params.filter((id) =>
      r.model.parameters.some((p) => p.id === id),
    );
    const output = exportModel(rig, { parameters });
    const exportMs = performance.now() - t;
    const name = f.name + "-" + parameters.length,
      dir = "out/" + name;
    await save(dir, output);
    const test = verify(rig, (n) => fs.readFileSync(dir + "/" + n));
    const item = {
      name,
      bindMs,
      exportMs,
      moc: output.report.mocBytes,
      total: output.report.bytes,
      ...test,
    };
    console.log(item);
    results.push(item);
  }
}
fs.writeFileSync("out/bench.json", JSON.stringify(results, null, 2));
