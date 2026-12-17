import { turnFrames, blinkAxis, floor, type TurnModel } from "./turn.ts";
import { correct, type EditableModel } from "./corrections.ts";
import { landParts } from "@ikijs/engine";
import type { IkiModel, IkiPart } from "@ikijs/format";
export type Pose = Record<string, number>;
export type Frame = { xy: Float32Array; alpha: number };
export type Options = {
  parameters?: string[];
  pixelError?: number;
  alphaError?: number;
  maxKeys?: number;
  maxFrames?: number;
  maxAxes?: number;
  maxBytes?: number;
  atlasLimit?: number;
  strict?: boolean;
};
export const defaults = {
  pixelError: 0.5,
  alphaError: 0.015,
  maxKeys: 32,
  maxFrames: 256,
  maxAxes: 4,
  maxBytes: 8 * 1024 * 1024,
  atlasLimit: 4096,
  strict: true,
};
export function evaluate(model: TurnModel, pose: Pose, parts = model.parts) {
  return evaluated(model, pose, parts);
}
// Reuse a single mesh's expression across angular samples, only inside one bake.
function evaluated(
  model: TurnModel,
  pose: Pose,
  parts: IkiPart[],
  cache?: Map<string, Frame>,
) {
  const base = (q: Pose, subset: IkiPart[]) => {
    if (!cache || subset.length !== 1) return raw(model, q, subset);
    const id = subset[0].id,
      key = JSON.stringify([id, q]);
    let frame = cache.get(key);
    if (!frame) {
      frame = raw(model, q, subset).get(id)!;
      if (cache.size >= 2048) cache.delete(cache.keys().next().value!);
      cache.set(key, frame);
    }
    return new Map([[id, frame]]);
  };
  const frames = model.turn
    ? turnFrames(model.turn, pose, parts, base)
    : base(pose, parts);
  if ((model as EditableModel).corrections?.length)
    for (const p of parts) {
      const frame = frames.get(p.id)!;
      const xy = cache ? frame.xy.slice() : frame.xy;
      correct(model, p, pose, xy);
      if (cache) frames.set(p.id, { ...frame, xy });
    }
  return frames;
}
function raw(model: IkiModel, pose: Pose, parts: IkiPart[]) {
  const points = landParts(
    model,
    pose,
    parts.map((p) => p.id),
  );
  const result = new Map<string, Frame>();
  for (const p of parts) {
    let a = p.color[3] * (p.transform.opacity ?? 1);
    for (const b of p.bindings ?? [])
      if (b.channel === "opacity") {
        const param = model.parameters.find((q) => q.id === b.parameter)!;
        const t =
          param.min === param.max
            ? 0
            : ((pose[b.parameter] ?? param.default) - param.min) /
              (param.max - param.min);
        a *= b.from + (b.to - b.from) * Math.min(1, Math.max(0, t));
      }

    result.set(p.id, {
      xy: points.get(p.id)!,
      alpha: Math.min(1, Math.max(0, a)),
    });
  }
  return result;
}
export class BudgetError extends Error {
  constructor(public diagnostics: string[]) {
    super(diagnostics.join("; "));
  }
}
function diff(a: Frame, b: Frame, mid?: Frame, t = 0.5) {
  let px = 0;
  for (let i = 0; i < a.xy.length; i += 2) {
    const delta = (k: number) =>
      mid ? (1 - t) * a.xy[k] + t * b.xy[k] - mid.xy[k] : a.xy[k] - b.xy[k];
    px = Math.max(px, Math.hypot(delta(i), delta(i + 1)));
  }
  return {
    px,
    alpha: Math.abs(
      mid ? (1 - t) * a.alpha + t * b.alpha - mid.alpha : a.alpha - b.alpha,
    ),
  };
}
function driverKeys(model: TurnModel, p: IkiPart, id: string) {
  const keys: number[] = ((model as EditableModel).corrections ?? [])
    .filter((c) => c.part === p.id && c.parameter === id)
    .map((c) => c.value!);
  const t = model.turn,
    f = t?.features.find((f) => f.id === p.id);
  if (t && f) {
    if (blinkAxis(t, f) === id) keys.push(floor);
    if (id === t.axes.yaw || id === t.axes.pitch) {
      if (t.options.strategy === "styled") keys.push(-2, 2);
      return { keys, linked: true };
    }
  }
  let linked = false;
  const links: Array<IkiPart | NonNullable<IkiModel["deformers"]>[number]> = [
    p,
  ];
  let parent = p.deformer;
  while (parent) {
    const d = model.deformers!.find((d) => d.id === parent)!;
    links.push(d);
    parent = d.parent;
  }
  for (const node of links) {
    if ("bindings" in node && node.bindings?.some((b) => b.parameter === id))
      linked = true;
    if (!("warps" in node || "warp2d" in node)) continue;
    for (const w of node.warps ?? [])
      if (w.parameter === id) keys.push(...w.keyforms.map((k) => k.value));
    const w = node.warp2d;
    if (w?.parameter === id) keys.push(...w.valuesX);
    if (w?.parameterY === id) keys.push(...w.valuesY);
  }
  return { keys, linked: linked || keys.length > 0 };
}
export function sample(model: TurnModel, options: Options = {}) {
  const turn = model.turn;
  const expressions = turn ? new Map<string, Frame>() : undefined;
  const single = (pose: Pose, p: IkiPart) =>
    evaluated(model, pose, [p], expressions).get(p.id)!;
  const o = {
    ...defaults,
    ...(turn
      ? { maxFrames: 4096, maxBytes: 32 * 1024 * 1024, pixelError: 2 }
      : {}),
    ...options,
  };
  for (const key of [
    "maxFrames",
    "maxKeys",
    "maxAxes",
    "maxBytes",
    "atlasLimit",
  ] as const)
    if (!Number.isSafeInteger(o[key]) || o[key] < 1)
      throw Error("BAD_LIMIT " + key);
  if (
    o.maxKeys < 3 ||
    o.maxKeys > 128 ||
    o.maxFrames > 4096 ||
    o.maxAxes > 6 ||
    o.atlasLimit > 4096 ||
    o.maxBytes > 32 * 1024 * 1024 ||
    ![o.pixelError, o.alphaError].every((x) => Number.isFinite(x) && x > 0)
  )
    throw Error("BAD_LIMIT");
  const preferred = [
    ...(turn
      ? [turn.axes.yaw, turn.axes.pitch, turn.axes.right, turn.axes.left]
      : ["ParamAngleX", "ParamEyeLOpen", "ParamEyeROpen"]),
    "ParamMouthOpenY",
  ].filter((id) => model.parameters.some((p) => p.id === id));
  const corrected = ((model as EditableModel).corrections ?? []).flatMap((c) =>
    c.parameter ? [c.parameter] : [],
  );
  const ids = options.parameters ?? [
    ...new Set([
      ...(preferred.length ? preferred : model.parameters.map((p) => p.id)),
      ...corrected,
    ]),
  ];
  if (new Set(ids).size !== ids.length) throw Error("DUPLICATE_PARAMETER");
  const base = evaluate(model, {}),
    warnings: string[] = [],
    inactive: string[] = [];
  const plan = model.parts.map((p) => ({
    part: p,
    axes: [] as number[],
    frames: 1,
  }));
  const params = [] as (IkiModel["parameters"][number] & { keys: number[] })[];
  for (const id of ids) {
    const p = model.parameters.find((a) => a.id === id);
    if (!p) throw Error("UNKNOWN_PARAMETER " + id);
    if (p.min === p.max) {
      inactive.push(id);
      continue;
    }
    const candidates = plan
      .map((item) => ({ ...driverKeys(model, item.part, id), item }))
      .filter((c) => c.linked);
    if (!candidates.length) {
      inactive.push(id);
      continue;
    }
    const cache = new Map<number, Map<string, Frame>>([[p.default, base]]);
    function get(v: number) {
      if (!cache.has(v))
        cache.set(
          v,
          evaluate(
            model,
            { [id]: v },
            candidates.map((c) => c.item.part),
          ),
        );
      return cache.get(v)!;
    }
    const seed = [
      ...new Set([
        p.min,
        p.default,
        p.max,
        ...candidates.flatMap((c) => c.keys),
      ]),
    ]
      .filter((k) => k >= p.min && k <= p.max)
      .sort((a, b) => a - b);
    if (seed.length > o.maxKeys) {
      warnings.push("KEY_LIMIT " + id);
      continue;
    }
    // Keep structurally coupled drivers too, including expressions invisible at rest.
    const active = candidates.filter((c) => {
      const name = c.item.part.id;
      return (
        seed.some((v) => {
          const d = diff(base.get(name)!, get(v).get(name)!);
          return d.px > 0.0001 || d.alpha > 1e-6;
        }) ||
        c.item.part.bindings?.some(
          (b) => b.channel === "opacity" && b.parameter === id,
        ) ||
        c.keys.length > 0
      );
    });
    if (!active.length) {
      inactive.push(id);
      continue;
    }
    let keys = seed;
    while (true) {
      let score = 1,
        split = 0;
      for (let k = 1; k < keys.length; k++) {
        const l = keys[k - 1],
          r = keys[k];
        for (const t of [0.25, 0.5, 0.75]) {
          const m = l + (r - l) * t;
          for (const {
            item: { part: q },
          } of active) {
            const d = diff(
              get(l).get(q.id)!,
              get(r).get(q.id)!,
              get(m).get(q.id)!,
              t,
            );
            const e = Math.max(
              (2 * d.px) / o.pixelError,
              d.alpha / o.alphaError,
            );
            if (e > score) {
              score = e;
              split = m;
            }
          }
        }
      }
      if (score === 1) break;
      if (keys.length >= o.maxKeys) {
        warnings.push("KEY_LIMIT " + id + " ratio=" + score.toFixed(2));
        break;
      }
      keys = [...keys, split].sort((a, b) => a - b);
    }
    const accepted = active.filter(({ item }) => {
      const reason =
        item.axes.length >= o.maxAxes
          ? "AXIS_LIMIT"
          : item.frames * keys.length > o.maxFrames
            ? "FRAME_LIMIT"
            : "";
      if (reason) warnings.push(reason + " " + item.part.id + " " + id);
      return !reason;
    });
    if (!accepted.length) continue;
    for (const { item } of accepted) {
      item.axes.push(params.length);
      item.frames *= keys.length;
    }
    params.push({ ...p, keys });
  }
  // Check every edge of each retained local lattice. Split the worst interval on
  // each axis, respecting the shared binding's cost across all affected meshes.
  function gridFor(axes: number[]) {
    let grid: Pose[] = [{}];
    for (const i of axes) {
      const a = params[i];
      grid = a.keys.flatMap((v) =>
        grid.map((prev) => ({ ...prev, [a.id]: v })),
      );
    }
    return grid;
  }
  function checkBudget() {
    const bytesFloor = plan.reduce(
      (n, s) => n + s.frames * ((s.part.mesh?.vertices.length ?? 8) * 4 + 12),
      0,
    );
    if (bytesFloor > o.maxBytes)
      throw new BudgetError([
        ...warnings,
        "BYTE_LIMIT keyform minimum " + bytesFloor,
      ]);
  }
  if (!params.length)
    throw new BudgetError([...warnings, "NO_ACTIVE_PARAMETERS"]);
  if (warnings.length && o.strict) throw new BudgetError(warnings);
  checkBudget();
  const refinements: string[] = [];
  const blocked = new Set<number>();
  for (let round = 0; round < o.maxKeys; round++) {
    const split = new Map<
      number,
      { score: number; value: number; part: string }
    >();
    for (const item of plan) {
      if (item.axes.length < 2) continue;
      const q = item.part,
        grid = gridFor(item.axes),
        ends = grid.map((v) => single(v, q));
      let stride = 1;
      for (const i of item.axes) {
        const a = params[i],
          keys = a.keys;
        if (!blocked.has(i))
          for (let j = 0; j < grid.length; j++) {
            const index = Math.floor(j / stride) % keys.length;
            if (index + 1 === keys.length) continue;
            for (const t of [0.25, 0.5, 0.75]) {
              const value = keys[index] + (keys[index + 1] - keys[index]) * t;
              const mid = single({ ...grid[j], [a.id]: value }, q);
              const d = diff(ends[j], ends[j + stride], mid, t),
                score = Math.max(
                  (2 * d.px) / o.pixelError,
                  d.alpha / o.alphaError,
                );
              if (score > (split.get(i)?.score ?? 1))
                split.set(i, { score, value, part: q.id });
            }
          }
        stride *= keys.length;
      }
    }
    if (!split.size) break;
    let changed = false;
    for (const [i, { value, part, score }] of split) {
      const a = params[i],
        n = a.keys.length,
        affected = plan.filter((q) => q.axes.includes(i));
      if (
        n >= o.maxKeys ||
        affected.some((s) => (s.frames / n) * (n + 1) > o.maxFrames)
      ) {
        warnings.push(
          "JOINT_LIMIT " + part + " " + a.id + " ratio=" + score.toFixed(2),
        );
        blocked.add(i);
        continue;
      }
      for (const s of affected) s.frames = (s.frames / n) * (n + 1);
      a.keys.push(value);
      a.keys.sort((a, b) => a - b);
      refinements.push(a.id + "@" + value);
      changed = true;
    }
    checkBudget();
    if (!changed) break;
  }
  if (warnings.length && o.strict) throw new BudgetError(warnings);
  const meshes = plan.map(({ part, axes }) => {
    const grid = gridFor(axes);
    const frames = grid.map((state) => single(state, part));
    return { part, axes, frames };
  });
  return {
    meshes,
    params,
    refinements,
    warnings,
    inactive,
    excluded: model.parameters
      .filter((p) => !ids.includes(p.id))
      .map((p) => p.id),
    limits: o,
  };
}
