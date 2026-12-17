import { evaluate, type Frame, type Pose } from "./sampling.ts";
import type { IkiModel, IkiParameter, IkiPart } from "@ikijs/format";
// Off-grid deterministic check of the local multilinear interpolant. Separate
// from post-export verification, which uses a different seed and binary reader.
export function probe(
  model: IkiModel,
  params: (IkiParameter & { keys: number[] })[],
  meshes: { part: IkiPart; axes: number[]; frames: Frame[] }[],
) {
  let seed = 541,
    px = 0,
    alpha = 0,
    worst = "",
    count = 0;
  for (let n = 0; n < 48; n++) {
    const v: Pose = {};
    const spans = params.map((p) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const x = p.min + ((p.max - p.min) * seed) / 4294967296;
      v[p.id] = x;
      const j = p.keys.findIndex((k) => k >= x),
        i = Math.max(0, j - 1);
      return {
        i,
        t: (x - p.keys[i]) / (p.keys[i + 1] - p.keys[i]),
        size: p.keys.length,
      };
    });
    const truth = evaluate(model, v);
    for (const { part, axes, frames } of meshes) {
      const ref = truth.get(part.id)!;
      const xy = new Float64Array(ref.xy.length);
      let a = 0;
      for (let mask = 0; mask < 2 ** axes.length; mask++) {
        let w = 1,
          k = 0,
          stride = 1;
        for (const [j, axis] of axes.entries()) {
          const { i, t, size } = spans[axis],
            hi = (mask >> j) & 1;
          w *= hi ? t : 1 - t;
          k += (i + hi) * stride;
          stride *= size;
        }
        const f = frames[k];
        a += w * f.alpha;
        for (let j = 0; j < xy.length; j++) xy[j] += w * f.xy[j];
      }
      alpha = Math.max(alpha, Math.abs(ref.alpha - a));
      for (let i = 0; i < xy.length; i += 2) {
        const error = Math.hypot(xy[i] - ref.xy[i], xy[i + 1] - ref.xy[i + 1]);
        if (error > px) {
          worst = part.id;
          px = error;
        }
        count++;
      }
    }
  }
  return { count, px, alpha, worst };
}
