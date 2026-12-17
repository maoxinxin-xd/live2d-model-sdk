import test from "node:test";
import assert from "node:assert/strict";
import {
  bind,
  fromIki,
  exportModel,
  BudgetError,
  evaluate,
} from "../src/index.ts";
import {
  robot,
  four,
  extended,
  custom,
  hasLocalLayers,
} from "../examples/fixtures.ts";
import { verify } from "./reader.ts";
const rig = bind(robot());
test("PNG binding, independent order, mask, UV and all four pose channels", () => {
  const { files, report } = exportModel(rig);
  assert.deepEqual(
    report.parameters.map((p) => p.id),
    four,
  );
  const v = verify(rig, (n) => files[n as keyof typeof files], 32);
  assert.equal(v.masks, 2);
  assert(v.max < 0.25);
  assert(Object.values(v.motion).every((x) => x > 1));
  assert(report.parts.every((p) => p.axes.length <= 2));
  assert(report.excluded.length > 0);
});
test("serialized Iki and independent semantic-free driver discovery", () => {
  const json = JSON.parse(
    JSON.stringify(rig.model).replaceAll("ParamMouthOpenY", "CustomJaw"),
  );
  const r = fromIki(json, rig.images);
  const { files, report } = exportModel(r, { parameters: ["CustomJaw"] });
  assert.deepEqual(report.parts.find((p) => p.id === "mouth")?.axes, [
    "CustomJaw",
  ]);
  assert(
    verify(r, (n) => files[n as keyof typeof files], 12).motion.CustomJaw > 1,
  );
});
test("nonlinear combination refinement and joint budget diagnostics", () => {
  const parameters = extended.slice(0, 6);
  const { files, report } = exportModel(rig, { parameters });
  assert(report.refinements.length > 0);
  assert(verify(rig, (n) => files[n as keyof typeof files], 32).max < 0.25);
  assert.throws(
    () => exportModel(rig, { parameters, maxKeys: 3 }),
    /JOINT_LIMIT/,
  );
});
test("size, atlas, channel and product budgets fail explicitly", () => {
  for (const [k, v, code] of [
    ["maxBytes", 30, "BYTE_LIMIT"],
    ["maxFrames", 3, "FRAME_LIMIT"],
    ["maxAxes", 1, "AXIS_LIMIT"],
    ["atlasLimit", 64, "ATLAS_LIMIT"],
  ] as const)
    assert.throws(() => exportModel(rig, { [k]: v }), new RegExp(code));
  assert.throws(
    () => exportModel(rig, { parameters: ["bad"] }),
    /UNKNOWN_PARAMETER/,
  );
  assert.throws(() => exportModel(rig, { parameters: [] }), BudgetError);
  const out = exportModel(rig, { strict: false, maxAxes: 1 });
  assert(out.report.warnings.some((s) => s.startsWith("AXIS_LIMIT")));
  assert.throws(
    () =>
      exportModel(rig, {
        strict: false,
        maxBytes: out.report.bytes - 1,
        maxAxes: 1,
      }),
    /BYTE_LIMIT total/,
  );
});
test("bad layer contracts fail and opacity multiplier survives reload", () => {
  assert.throws(() => bind([]), /NO_LAYERS/);
  assert.throws(() => bind(robot().slice(1)));
  const copy = fromIki(structuredClone(rig.model), rig.images);
  const part = copy.model.parts.find((p) => p.id === "mouth")!;
  part.transform.opacity = 0.6;
  part.bindings ??= [];
  part.bindings.push({
    parameter: "ParamMouthOpenY",
    channel: "opacity",
    from: 0,
    to: 1,
  });
  assert.equal(
    evaluate(copy.model, { ParamMouthOpenY: 0.5 }).get("mouth")!.alpha,
    0.3,
  );
  const { files } = exportModel(copy);
  assert(verify(copy, (n) => files[n as keyof typeof files], 16).alpha < 1e-5);
});
function verifyExtended(layers: ReturnType<typeof robot>, masks: number) {
  const r = bind(layers);
  const { files, report } = exportModel(r, { parameters: extended });
  const v = verify(r, (n) => files[n as keyof typeof files], 64);
  assert.equal(v.masks, masks);
  assert.equal(report.parameters.length, 8);
  assert(Object.values(v.motion).every((x) => x > 1));
  assert(v.alpha < 0.015 && v.rmse < 0.02);
  assert(report.parameters.some((p) => p.keys.length > 4));
}
test("eight-axis integration with procedural brows and lashes", () =>
  verifyExtended(robot(true), 4));
if (hasLocalLayers)
  test("local eight-axis reference", () => verifyExtended(custom(), 4));
