// Optional local verification. Use only an authorized, trusted Cubism Core build.
import vm from "node:vm";
import fs from "node:fs";
import assert from "node:assert/strict";
if (!process.env.CORE_JS) throw Error("CORE_JS required");
const env = {
  console,
  setTimeout,
  clearTimeout,
  atob,
  btoa,
  TextDecoder,
  TextEncoder,
  performance,
  ArrayBuffer,
  Uint8Array,
  Float32Array,
  WebAssembly,
  document: { currentScript: null },
};
env.window = env;
env.self = env;
vm.runInNewContext(fs.readFileSync(process.env.CORE_JS, "utf8"), env, {
  timeout: 5000,
});
await new Promise((r) => setTimeout(r, 500));
const C = env.Live2DCubismCore;
console.log(C.Version.csmGetVersion().toString(16));
for (const dir of process.argv.slice(2)) {
  const read = (n) => fs.readFileSync(dir + "/" + n),
    report = JSON.parse(read("report.json")),
    settings = JSON.parse(read("model.model3.json"));
  const moc = C.Moc.fromArrayBuffer(
    Uint8Array.from(read(settings.FileReferences.Moc)).buffer,
  );
  assert(moc);
  const m = C.Model.fromMoc(moc);
  assert(m);
  const p = m.parameters,
    d = m.drawables;
  m.update();
  const order = Array.from(d.ids).sort(
    (a, b) =>
      d.renderOrders[d.ids.indexOf(a)] - d.renderOrders[d.ids.indexOf(b)],
  );
  assert.deepEqual(
    order,
    report.parts.map((t) => t.id),
  );
  const rest = Array.from(d.vertexPositions, (a) => Array.from(a)),
    shift = {};
  for (let j = 0; j < p.count; j++) {
    p.values.set(p.defaultValues);
    p.values[j] =
      p.maximumValues[j] === p.defaultValues[j]
        ? p.minimumValues[j]
        : p.maximumValues[j];
    m.update();
    let moved = 0;
    for (let i = 0; i < d.count; i++)
      for (let k = 0; k < rest[i].length; k += 2)
        moved = Math.max(
          moved,
          Math.hypot(
            d.vertexPositions[i][k] - rest[i][k],
            d.vertexPositions[i][k + 1] - rest[i][k + 1],
          ) * m.canvasinfo.PixelsPerUnit,
        );
    shift[p.ids[j]] = moved;
    assert(moved > 0);
  }
  console.log(
    dir,
    d.count,
    Array.from(d.maskCounts).reduce((a, b) => a + b, 0),
    shift,
  );
  m.release();
  moc._release();
}
