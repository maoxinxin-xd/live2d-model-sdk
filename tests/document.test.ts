import { test } from "node:test";
import assert from "node:assert/strict";
import {
  Character,
  bind,
  evaluate,
  render,
  compare,
  exportModel,
} from "../src/index.ts";
import { robot } from "../examples/fixtures.ts";
import { verify } from "./reader.ts";
const r = bind(robot());
const make = () => new Character(r);
test("progressive query, immutable snapshot, optimistic locking and history branching", () => {
  const d = make();
  const id = d.query({ role: "eye", side: "left" })[0].id;
  assert.equal(id, "eye_R");
  assert(!("mesh" in d.inspect(id)));
  assert(d.inspect(id, ["mesh"]).mesh);
  const view = d.snapshot();
  view.model.parts[0].id = "foreign";
  assert.notEqual(d.snapshot().model.parts[0].id, "foreign");
  const saved = d.save();
  const invalid = d.request({
    op: "patch",
    base: 0,
    changes: [
      { op: "set", part: id, field: "opacity", value: 0.5 },
      { op: "shift", part: id, vertices: [-1], dx: 0, dy: 2 },
    ],
  });
  assert(!invalid.ok);
  assert.equal(invalid.error.index, 1);
  assert.equal(d.save(), saved);
  const result = d.change({
    op: "patch",
    base: 0,
    changes: [
      { op: "set", part: id, field: "opacity", value: 0.5 },
      { op: "shift", part: id, vertices: [0], dx: 1, dy: 0 },
    ],
  });
  assert.equal(result.diff.length, 1);
  assert.equal(d.inspect(id).transform.opacity, 0.5);
  const stale = d.request({ op: "undo", base: 0 });
  assert(!stale.ok);
  assert.equal(stale.error.code, "VERSION_CONFLICT");
  const expected = d.snapshot();
  d.change({ op: "undo", base: 1 });
  const opened = Character.open(d.save());
  assert.deepEqual(opened.snapshot(), r);
  opened.change({ op: "redo", base: 2 });
  assert.deepEqual(opened.snapshot(), expected);
  opened.change({ op: "undo", base: 3 });
  opened.change({
    op: "patch",
    base: 4,
    changes: [{ op: "shift", part: id, vertices: [1], dx: -1, dy: 0 }],
  });
  assert.equal(opened.describe().redo, 0);
  assert.equal(opened.version, 5);
});
test("local keyed delta reaches binary reader, render and history", () => {
  const d = make(),
    id = "eye_R",
    parameter = "ParamEyeROpen";
  const v = d.change({
    op: "patch",
    base: 0,
    changes: [{ op: "key", part: id, parameter, value: 0.5, dx: 0, dy: 2 }],
  });
  assert.equal(v.version, 1);
  const s = Character.open(d.save()).snapshot();
  for (const value of [0, 0.5, 1]) {
    const pose = { [parameter]: value };
    const old = evaluate(r.model, pose),
      now = evaluate(s.model, pose);
    for (const [name, f] of now)
      f.xy.forEach((x, i) =>
        assert(
          Math.abs(
            x -
              old.get(name)!.xy[i] +
              (name === id && value === 0.5 && i % 2 ? 2 : 0),
          ) < 0.0001,
        ),
      );
  }
  const { files } = exportModel(s);
  assert(verify(s, (n) => files[n as keyof typeof files], 16).max < 0.5);
  assert.throws(
    () => render(s, {}, { x: 0, y: 0, width: 0, height: 1 }),
    /BAD_CROP/,
  );
  assert(
    compare(
      r,
      s,
      { [parameter]: 0.5 },
      { x: 220, y: 30, width: 180, height: 180 },
    ).changed > 0,
  );
});
test("default export includes edited channels outside the initial four", () => {
  const d = make();
  d.change({
    op: "patch",
    base: 0,
    changes: [
      {
        op: "key",
        part: "iris_R",
        parameter: "ParamEyeBallX",
        value: 0.45,
        vertices: [0],
        dx: 1,
        dy: 0,
      },
    ],
  });
  const { report } = exportModel(d.snapshot());
  assert(
    report.parameters.some(
      (p) => p.id === "ParamEyeBallX" && p.keys.includes(0.45),
    ),
  );
});
