import { encode, decode } from "fast-png";
import { evaluate, type Pose } from "./sampling.ts";
import { rgba, type Rig } from "./rig.ts";
export type Crop = { x: number; y: number; width: number; height: number };
/** CPU diagnostic rasterizer. Top-left crop coordinates, nearest texture sampling. */
export function render(rig: Rig, pose: Pose = {}, crop?: Crop) {
  const { model, images } = rig,
    canvas = model.canvas,
    { x: left, y: top, width, height } = crop ?? { x: 0, y: 0, ...canvas };
  if (
    ![left, top, width, height].every(Number.isSafeInteger) ||
    left < 0 ||
    top < 0 ||
    width <= 0 ||
    height <= 0 ||
    left + width > canvas.width ||
    top + height > canvas.height ||
    width * height > 16777216
  )
    throw Error("BAD_CROP");
  for (const [id, v] of Object.entries(pose)) {
    const a = model.parameters.find((p) => p.id === id);
    if (!a || !Number.isFinite(v) || v < a.min || v > a.max)
      throw Error("BAD_POSE " + id);
  }
  const frames = evaluate(model, pose),
    cache = new Map<string, Uint8Array>(),
    data = new Uint8Array(4 * width * height);
  const maskIds = new Set(model.parts.flatMap((p) => p.clip?.masks ?? []));
  const temp = new Uint8Array(data.length);
  function layer(id: string) {
    const p = model.parts.find((p) => p.id === id)!;
    if (p.occlusion) throw Error("OCCLUSION_UNSUPPORTED " + id);
    const { xy, alpha } = frames.get(id)!,
      im = rgba(images.get(id)!),
      {
        x,
        y,
        width: w,
        height: h,
      } = p.texture?.uv ?? { x: 0, y: 0, width: 1, height: 1 };
    const { uvs: uv, indices: idx } = p.mesh ?? {
      uvs: [x, y + h, x + w, y + h, x, y, x + w, y],
      indices: [0, 1, 2, 1, 3, 2],
    };
    temp.fill(0);
    const X = (j: number) => canvas.width / 2 + xy[j] - left,
      Y = (j: number) => canvas.height / 2 - xy[j + 1] - top;
    for (let k = 0; k < idx.length; k += 3) {
      const a = idx[k] * 2,
        b = idx[k + 1] * 2,
        c = idx[k + 2] * 2,
        x0 = X(a),
        y0 = Y(a),
        dx = X(b) - x0,
        dy = Y(b) - y0,
        ex = X(c) - x0,
        ey = Y(c) - y0,
        det = dx * ey - dy * ex;
      if (Math.abs(det) < 1e-8) continue;
      for (
        let j = Math.max(0, Math.floor(Math.min(y0, Y(b), Y(c))));
        j < Math.min(height, Math.max(y0, Y(b), Y(c)));
        j++
      )
        for (
          let i = Math.max(0, Math.floor(Math.min(x0, X(b), X(c))));
          i < Math.min(width, Math.max(x0, X(b), X(c)));
          i++
        ) {
          const u = ((i + 0.5 - x0) * ey - (j + 0.5 - y0) * ex) / det,
            v = ((j + 0.5 - y0) * dx - (i + 0.5 - x0) * dy) / det,
            t = 1 - u - v;
          if (u < 0 || v < 0 || t < 0) continue;
          const at = (o: number, n: number) =>
            Math.max(
              0,
              Math.min(
                n - 1,
                Math.floor(n * (uv[a + o] * t + uv[b + o] * u + uv[c + o] * v)),
              ),
            );
          const s = 4 * (at(1, im.height) * im.width + at(0, im.width)),
            q = 4 * (j * width + i);
          for (let l = 0; l < 3; l++)
            temp[q + l] = Math.round(im.data[s + l] * p.color[l]);
          temp[q + 3] = Math.round(im.data[s + 3] * alpha);
        }
    }
    return temp;
  }
  for (const id of maskIds) {
    const im = layer(id);
    const mask = new Uint8Array(width * height);
    for (let i = 0; i < mask.length; i++) mask[i] = im[i * 4 + 3];
    cache.set(id, mask);
  }
  for (const p of model.parts.slice().sort((a, b) => a.order - b.order)) {
    const im = layer(p.id);
    for (let q = 0; q < data.length; q += 4) {
      if (!im[q + 3]) continue;
      let mask = 1;
      if (p.clip) {
        mask = 0;
        for (const id of p.clip.masks)
          mask = Math.max(mask, cache.get(id)![q / 4] / 255);
      }
      const a = (im[q + 3] / 255) * mask,
        b = (data[q + 3] / 255) * (1 - a);
      if (!a) continue;
      for (let k = 0; k < 3; k++)
        data[q + k] = Math.round((im[q + k] * a + data[q + k] * b) / (a + b));
      data[q + 3] = Math.round((a + b) * 255);
    }
  }
  return encode({ data, width, height, channels: 4 });
}
export function compare(before: Rig, after: Rig, pose: Pose, crop: Crop) {
  const a = decode(render(before, pose, crop)),
    b = decode(render(after, pose, crop));
  const { width: w, height } = crop,
    width = 3 * w,
    data = new Uint8Array(width * height * 4);
  let changed = 0;
  for (let i = 0; i < w * height; i++) {
    const q = 4 * (Math.floor(i / w) * width + (i % w));
    let delta = 0;
    for (let k = 0; k < 4; k++) {
      data[q + k] = a.data[i * 4 + k];
      data[q + 4 * w + k] = b.data[i * 4 + k];
      delta = Math.max(delta, Math.abs(a.data[i * 4 + k] - b.data[i * 4 + k]));
    }
    if (delta) changed++;
    data.set([Math.min(255, delta * 4), 0, 0, 255], q + 8 * w);
  }
  return { changed, png: encode({ width, height, data, channels: 4 }) };
}
