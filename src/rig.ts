import type { TurnModel } from "./turn.ts";
import {
  createLayerSetMeasurer,
  generateIkiFromLayerSet,
  parseLayerRoles,
  partIdsOfRole,
} from "@ikijs/editor";
import { parseIkiModel } from "@ikijs/format";
import { decode, encode } from "fast-png";
export type Layer = { role: string; png: Uint8Array };
export type Rig = { model: TurnModel; images: Map<string, Uint8Array> };
export function rgba(png: Uint8Array) {
  if (png.byteLength < 24) throw Error("PNG_HEADER");
  const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
  if (view.getUint32(16) * view.getUint32(20) > 16777216)
    throw Error("PNG_PIXEL_LIMIT");
  const { data, width, height, channels, depth } = decode(png);
  if (depth !== 8 || channels !== 4) throw Error("PNG_RGBA8_REQUIRED");
  return { width, height, data: Uint8Array.from(data) };
}
export function bind(layers: Layer[]): Rig {
  if (!layers.length) throw Error("NO_LAYERS");
  const roles = parseLayerRoles(layers.map((l) => l.role + ".png"));
  const images = new Map<string, Uint8Array>();
  const { width, height } = rgba(layers[0].png),
    canvas = { width, height };
  const meter = createLayerSetMeasurer(canvas);
  for (const { role, fileName } of roles) {
    const image = rgba(layers.find((l) => l.role + ".png" === fileName)!.png);
    if (image.width !== width || image.height !== height)
      throw Error("CANVAS_MISMATCH " + role);
    const layer = meter.add({ role, fileName, rgba: image.data });
    if (!layer) throw Error("EMPTY_LAYER " + role);
    const { x, y, w, h } = layer.bbox,
      data = new Uint8Array(w * h * 4);
    for (let j = 0; j < h; j++) {
      const offset = 4 * ((y + j) * width + x);
      data.set(image.data.subarray(offset, offset + 4 * w), j * w * 4);
    }
    const png = encode({ width: w, height: h, data, channels: 4 });
    for (const id of partIdsOfRole(role)) images.set(id, png);
  }
  const result = meter.finish();
  const model = parseIkiModel(
    generateIkiFromLayerSet(result.layers, canvas, result.turnOptions),
  );
  return { model, images };
}
// Existing Iki meshes use atlas-space UVs. Supply their full original texture per part.
export function fromIki(
  json: unknown,
  images: Map<string, Uint8Array> = new Map(),
): Rig {
  if (
    json &&
    typeof json === "object" &&
    ("corrections" in json || "turn" in json)
  )
    throw Error("USE_CHARACTER_OPEN");
  const model = parseIkiModel(json),
    out = new Map(images),
    cache = new Map<number, Uint8Array>();
  for (const part of model.parts) {
    if (out.has(part.id)) continue;
    if (!part.texture) {
      out.set(
        part.id,
        encode({
          width: 1,
          height: 1,
          data: new Uint8Array([255, 255, 255, 255]),
          channels: 4,
        }),
      );
      continue;
    }
    const k = part.texture.index,
      src = model.textures?.[k]?.source;
    if (!cache.has(k)) {
      if (!src?.startsWith("data:image/png;base64,"))
        throw Error("NEED_PNG " + part.id);
      cache.set(
        k,
        Uint8Array.from(atob(src.split(",")[1]), (s) => s.charCodeAt(0)),
      );
    }
    out.set(part.id, cache.get(k)!);
  }
  return { model, images: out };
}
export function atlas({ model, images }: Rig, limit: number) {
  const seen = new Map<Uint8Array, Map<string, ReturnType<typeof rgba>>>();
  const byPart = new Map<string, ReturnType<typeof rgba>>();
  for (const p of model.parts) {
    const b = images.get(p.id);
    if (!b) throw Error("MISSING_TEXTURE " + p.id);
    const rgb = p.color.slice(0, 3),
      key = rgb.join(",");
    if (!seen.has(b)) seen.set(b, new Map());
    const colors = seen.get(b)!;
    if (!colors.has(key)) {
      const im = rgba(b);
      for (let i = 0; i < im.data.length; i += 4)
        for (let c = 0; c < 3; c++)
          im.data[i + c] = Math.round(im.data[i + c] * rgb[c]);
      colors.set(key, im);
    }
    byPart.set(p.id, colors.get(key)!);
  }
  const all = [...new Set(byPart.values())].sort((a, b) => b.height - a.height);
  for (let size = 64; size <= limit; size *= 2) {
    let x = 2,
      y = 2,
      row = 0;
    const boxes = new Map();
    for (const im of all) {
      const { width: w, height: h } = im;
      if (x + w + 2 > size) {
        x = 2;
        y += row + 4;
        row = 0;
      }
      if (x + w + 2 > size || y + h + 2 > size) break;
      boxes.set(im, {
        x,
        y,
        width: w,
        height: h,
        cropW: w,
        cropH: h,
        srcWidth: w,
        srcHeight: h,
        srcX: 0,
        srcY: 0,
        atlasIndex: 0,
      });
      row = Math.max(row, h);
      x += w + 4;
    }
    if (boxes.size !== all.length) continue;
    const data = new Uint8Array(size * size * 4);
    for (const im of all) {
      const { x, y, width: w, height: h } = boxes.get(im);
      for (let j = 0; j < h; j++)
        data.set(
          im.data.subarray(j * w * 4, (j + 1) * w * 4),
          ((y + j) * size + x) * 4,
        );
    }
    return {
      size,
      png: encode({ width: size, height: size, channels: 4, data }),
      regions: new Map([...byPart].map(([id, im]) => [id, boxes.get(im)])),
    };
  }
  throw Error("ATLAS_LIMIT " + limit);
}
