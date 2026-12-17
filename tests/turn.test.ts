import test from "node:test";
import assert from "node:assert/strict";
import {
  bind,
  Character,
  evaluate,
  withTurn,
  exportModel,
  render,
} from "../src/index.ts";
import { robot } from "../examples/fixtures.ts";
import { moves } from "../src/style.ts";
import { fit } from "../src/tps.ts";
import { verify, reader } from "./reader.ts";
const source = bind(robot(true));
const pose = {
  ParamAngleX: 30,
  ParamAngleY: -30,
  ParamEyeROpen: 0.5,
  ParamEyeLOpen: 0,
  ParamMouthOpenY: 1,
};
function near(a: Float32Array, b: Float32Array, tol: number) {
  assert.equal(a.length, b.length);
  for (const [i, v] of a.entries())
    assert(
      Math.abs(v - b[i]) < tol,
      "coordinate " + i + ": " + v + " vs " + b[i],
    );
}
test("pinned style channels and TPS interpolation", () => {
  assert.equal(Object.keys(moves(0, 0)).length, 79);
  assert(Object.values(moves(0, 0)).every((v) => v === 0));
  assert.equal(moves(1, 0).slide_x, 0.1649608612060547);
  const f = fit(
    [
      [0, 0],
      [1, 0],
      [0, 1],
      [1, 1],
    ],
    [[1], [3], [4], [6]],
  );
  assert(Math.abs(f(0.1, 0.2)[0] - 1.8) < 1e-9);
  assert.throws(
    () =>
      fit(
        [
          [0, 0],
          [0, 0],
          [1, 0],
        ],
        [[1], [2], [3]],
      ),
    /duplicate/,
  );
});
test("opt-in, explicit semantics, missing data and invalid strategy diagnostics", () => {
  assert.deepEqual(withTurn(source, { strategy: "iki" }), source);
  const r = structuredClone(source);
  r.model.parts.find((p) => p.id === "eye_R")!.id = "customEye";
  r.images.set("customEye", r.images.get("eye_R")!);
  const iris = r.model.parts.find((p) => p.id === "iris_R")!;
  iris.clip!.masks = ["customEye"];
  assert.throws(() => withTurn(r, { strategy: "styled" }), /TURN_EXPECT_ONE/);
  const config = {
    strategy: "styled",
    semantics: { customEye: { role: "eye", side: "left" } },
  } as const;
  const ok = withTurn(r, config);
  assert.equal(
    evaluate(ok.model, { ParamEyeROpen: 0 }).get("customEye")!.alpha,
    0,
  );
  assert.throws(
    () => withTurn(r, { ...config, axes: { pitch: "none" } }),
    /TURN_AXIS/,
  );
  delete iris.clip;
  assert.throws(() => withTurn(r, config), /TURN_IRIS_MASK/);
  assert.throws(
    () => withTurn(source, { strategy: "styled", strength: -0.1 }),
    /TURN_STRENGTH/,
  );
  assert.throws(
    () => withTurn(source, { strategy: "tps", pins: [{ at: [0, NaN] }] }),
    /TURN_PINS/,
  );
  const rig = withTurn(bind(robot()), { strategy: "styled" });
  assert(
    rig.model.turn?.warnings.some((w) => w.startsWith("NO_CLOSED_STROKE")),
  );
  assert.throws(() => exportModel(rig, { maxFrames: 2 }), /FRAME_LIMIT/);
});
test("strength scales a single displacement and TPS pins change the surface", () => {
  const pos = (strength: number) =>
    evaluate(
      withTurn(source, { strategy: "styled", strength }).model,
      pose,
    ).get("eye_R")!.xy;
  const a = pos(0),
    b = pos(1);
  near(
    a,
    evaluate(source.model, { ...pose, ParamAngleX: 0, ParamAngleY: 0 }).get(
      "eye_R",
    )!.xy,
    0.0001,
  );
  near(
    pos(0.7),
    a.map((v, i) => v + 0.7 * (b[i] - v)),
    0.0001,
  );
  const plain = withTurn(source, { strategy: "tps" }),
    at = plain.model.turn!.features.find((p) => p.id === "mouth")!.center;
  const custom = withTurn(source, {
    strategy: "tps",
    pins: [{ at, yawDelta: [-4, 0] }],
  });
  const v = evaluate(plain.model, pose).get("mouth")!.xy;
  assert(
    evaluate(custom.model, pose)
      .get("mouth")!
      .xy.some((x, i) => Math.abs(x - v[i]) > 2),
  );
});
for (const strategy of ["tps", "styled"] as const)
  test(
    strategy +
      " neutral, seam, blink, corrections, history and independent binary round trip",
    () => {
      const options =
        strategy === "styled"
          ? { strategy }
          : {
              strategy,
              pins: [
                {
                  at: [0, -60] as [number, number],
                  yawDelta: [-2, 0] as [number, number],
                },
              ],
            };
      const rig = withTurn(source, options),
        m = rig.model;
      assert.deepEqual(evaluate(m, {}), evaluate(source.model, {}));
      assert.throws(() => evaluate(m, { ParamAngleX: 31 }), /ANGLE/);
      assert.notDeepEqual(render(rig, pose), render(source, pose));
      for (const [a, b] of [
        [
          { ParamAngleX: -1e-5, ParamAngleY: -30 },
          { ParamAngleX: 1e-5, ParamAngleY: -30 },
        ],
        [{ ParamAngleY: -1e-5 }, { ParamAngleY: 1e-5 }],
      ]) {
        const x = evaluate(m, a),
          y = evaluate(m, b);
        for (const [id, f] of x) near(f.xy, y.get(id)!.xy, 0.001);
      }
      const frame = evaluate(m, pose);
      assert.equal(frame.get("eye_L")!.alpha, 0);
      for (const v of [0, 0.001, 0.019, 0.02]) {
        const f = evaluate(m, { ...pose, ParamEyeROpen: v });
        for (const p of m.parts) {
          const orig = evaluate(m, {}, [p]).get(p.id)!.xy,
            xy = f.get(p.id)!.xy,
            t = p.mesh!.indices;
          for (let z = 0; z < t.length; z += 3) {
            const i = t[z] * 2,
              j = t[z + 1] * 2,
              k = t[z + 2] * 2,
              det = (a: Float32Array) =>
                (a[j] - a[i]) * (a[k + 1] - a[i + 1]) -
                (a[j + 1] - a[i + 1]) * (a[k] - a[i]);
            assert(det(orig) * det(xy) > 0, p.id);
          }
        }
      }
      const d = new Character(source),
        initial = d.save();
      assert(
        !d.request({
          op: "patch",
          base: 0,
          changes: [
            { op: "turn", options },
            { op: "turn", options: { strategy: "styled", strength: 2 } },
          ],
        }).ok,
      );
      assert.equal(d.save(), initial);
      d.change({
        op: "patch",
        base: 0,
        changes: [
          { op: "turn", options },
          {
            op: "key",
            part: "lash_R",
            parameter: "ParamEyeROpen",
            value: 0.5,
            vertices: [0],
            dx: 0,
            dy: 2,
          },
        ],
      });
      const doc = Character.open(d.save());
      assert.equal(doc.describe().turn.strategy, strategy);
      assert.deepEqual(doc.snapshot(), d.snapshot());
      doc.change({ op: "undo", base: 1 });
      assert.deepEqual(doc.snapshot(), source);
      doc.change({ op: "redo", base: 2 });
      const after = doc.snapshot();
      const expected = frame.get("lash_R")!.xy.slice();
      expected[1] -= 2;
      near(evaluate(after.model, pose).get("lash_R")!.xy, expected, 0.0001);
      const output = exportModel(after);
      const read = (n: string) => output.files[n as keyof typeof output.files];
      const v = verify(after, read, 32);
      assert(v.max < 2 && v.alpha < 0.015);
      assert(v.motion.ParamAngleY > 1);
      const { pose: decoded } = reader(after, read);
      const at = decoded(pose);
      near(
        Float32Array.from(at.find((p) => p.id === "lash_R")!.xy),
        expected,
        0.001,
      );
      assert.equal(at.find((p) => p.id === "eye_L")!.alpha, 0);
      const initialTurn = new Character(rig);
      initialTurn.change({
        op: "patch",
        base: 0,
        changes: [{ op: "turn", options: { strategy: "iki" } }],
      });
      const loaded = Character.open(initialTurn.save());
      loaded.change({ op: "undo", base: 1 });
      assert.deepEqual(loaded.snapshot(), rig);
    },
  );
