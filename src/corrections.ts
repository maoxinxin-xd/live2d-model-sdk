import type { TurnModel } from "./turn.ts";
import type { IkiPart } from "@ikijs/format";
export type Correction = {
  part: string;
  parameter?: string;
  value?: number;
  vertices?: number[];
  dx: number;
  dy: number;
};
export type EditableModel = TurnModel & { corrections?: Correction[] };
export function correct(
  model: EditableModel,
  p: IkiPart,
  pose: Record<string, number>,
  xy: Float32Array,
) {
  for (const e of model.corrections ?? []) {
    if (e.part !== p.id) continue;
    let weight = 1;
    if (e.parameter) {
      const a = model.parameters.find((t) => t.id === e.parameter)!,
        v = pose[a.id] ?? a.default,
        k = e.value!;
      weight =
        v === k
          ? 1
          : v < k
            ? (v - a.min) / (k - a.min)
            : (a.max - v) / (a.max - k);
      weight = Math.min(1, Math.max(0, weight));
    }
    const apply = (i: number) => {
      xy[i * 2] += e.dx * weight;
      xy[i * 2 + 1] -= e.dy * weight;
    };
    if (e.vertices) e.vertices.forEach(apply);
    else for (let j = 0; j < xy.length; j += 2) apply(j / 2);
  }
}
