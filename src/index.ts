import { probe } from "./probes.ts";
import { generateMoc3 } from "../vendor/stretchy/moc3writer.js";
import { atlas, type Rig } from "./rig.ts";
import { sample, BudgetError, type Options } from "./sampling.ts";
export { bind, fromIki, type Rig, type Layer } from "./rig.ts";
export {
  evaluate,
  BudgetError,
  type Pose,
  type Options,
  type Frame,
} from "./sampling.ts";
export function exportModel(rig: Rig, options: Options = {}) {
  const { model } = rig;
  for (const p of model.parts) {
    if (p.occlusion) throw Error("OCCLUSION_UNSUPPORTED " + p.id);
    if (p.mesh && p.mesh.vertices.length > 131070)
      throw Error("INDEX_LIMIT " + p.id);
  }
  const { params, meshes, refinements, warnings, inactive, excluded, limits } =
    sample(model, options);
  const measured = probe(model, params, meshes);
  if (measured.px > limits.pixelError || measured.alpha > limits.alphaError) {
    warnings.push("POSE_ERROR " + JSON.stringify(measured));
    if (limits.strict) throw new BudgetError(warnings);
  }
  const { size, png, regions } = atlas(rig, limits.atlasLimit);
  const nodes = meshes
    .sort((a, b) => a.part.order - b.part.order)
    .map(({ part: p, axes, frames }, i) => {
      const {
        x,
        y,
        width: w,
        height: h,
      } = p.texture?.uv ?? { x: 0, y: 0, width: 1, height: 1 };
      const { uvs, indices } = p.mesh ?? {
        uvs: [x, y + h, x + w, y + h, x, y, x + w, y],
        indices: [0, 1, 2, 1, 3, 2],
      };
      const vertices = Array.from({ length: uvs.length / 2 }, (_, j) => ({
          x: frames[0].xy[j * 2],
          y: frames[0].xy[j * 2 + 1],
        })),
        triangles = Array.from({ length: indices.length / 3 }, (_, j) =>
          indices.slice(j * 3, j * 3 + 3),
        );
      return {
        type: "part",
        id: p.id,
        draw_order: i,
        mesh: { uvs, vertices, triangles },
        baked: { axes, frames, clips: p.clip?.masks ?? [] },
      };
    });
  const moc = new Uint8Array(
    generateMoc3({
      project: { canvas: model.canvas, nodes, parameters: params },
      regions,
      atlasSize: size,
      numAtlases: 1,
      bake: true,
    }),
  );
  const groups = [
    {
      Target: "Parameter",
      Name: "EyeBlink",
      Ids: model.turn
        ? [model.turn.axes.right, model.turn.axes.left]
        : ["ParamEyeLOpen", "ParamEyeROpen"],
    },
    { Target: "Parameter", Name: "LipSync", Ids: ["ParamMouthOpenY"] },
  ]
    .map((g) => ({
      ...g,
      Ids: g.Ids.filter((id) => params.some((p) => p.id === id)),
    }))
    .filter((g) => g.Ids.length);
  const settings = {
    Version: 3,
    FileReferences: { Moc: "model.moc3", Textures: ["atlas.png"] },
    Groups: groups,
  };
  const files = {
    "model.moc3": moc,
    "model.model3.json": new TextEncoder().encode(
      JSON.stringify(settings, null, 2),
    ),
    "atlas.png": png,
  };
  const bytes = Object.values(files).reduce((s, b) => s + b.length, 0);
  if (bytes > limits.maxBytes)
    throw new BudgetError([...warnings, "BYTE_LIMIT total " + bytes]);
  const report = {
    turn: {
      strategy: model.turn?.options.strategy ?? "iki",
      strength: model.turn?.options.strength,
      warnings: model.turn?.warnings.slice() ?? [],
    },
    limits: {
      pixelError: limits.pixelError,
      alphaError: limits.alphaError,
      maxFrames: limits.maxFrames,
      maxBytes: limits.maxBytes,
    },
    measured,
    refinements,
    bytes,
    mocBytes: moc.length,
    atlas: size,
    parameters: params,
    parts: nodes.map((n) => ({
      id: n.id,
      axes: n.baked.axes.map((a) => params[a].id),
      frames: n.baked.frames.length,
      masks: n.baked.clips,
    })),
    inactive,
    excluded,
    warnings,
    omitted: ["physics", "motions", "loops", "expressions"].filter(
      (f) => f in model,
    ),
  };
  return { files, report };
}
export type Output = ReturnType<typeof exportModel>;
export {
  Character,
  DocumentError,
  type Semantic,
  type Change,
  type Operation,
  type Request,
} from "./document.ts";
export { render, compare, type Crop } from "./render.ts";
export { withTurn, type TurnOptions } from "./turn.ts";
export type { Pin, Point } from "./tps.ts";
