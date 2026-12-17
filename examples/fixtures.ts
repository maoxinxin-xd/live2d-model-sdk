import fs from "node:fs";
import { encode } from "fast-png";
import type { Layer } from "../src/index.ts";
export const four = [
  "ParamAngleX",
  "ParamEyeLOpen",
  "ParamEyeROpen",
  "ParamMouthOpenY",
];
export const extended = [
  ...four,
  "ParamEyeBallX",
  "ParamMouthForm",
  "ParamBrowLY",
  "ParamBrowRY",
];
// Original floating amber robot. The extended case adds eyebrows and lashes.
export function robot(extra = false): Layer[] {
  const width = 448,
    height = 320;
  function shape(
    role: string,
    cx: number,
    cy: number,
    w: number,
    h: number,
    rgb: number[],
    power = 2,
  ) {
    const data = new Uint8Array(width * height * 4);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++)
        if (
          (Math.abs(x - cx) / w) ** power + (Math.abs(y - cy) / h) ** power <
          1
        )
          data.set([...rgb, 255], 4 * (y * width + x));
    return { role, png: encode({ width, height, data, channels: 4 }) };
  }
  return [
    shape("face", 224, 160, 177, 137, [246, 175, 49], 4),
    shape("eye_L", 149, 137, 42, 36, [255, 249, 225]),
    shape("eye_R", 299, 137, 42, 36, [255, 249, 225]),
    shape("iris_L", 149, 137, 15, 28, [41, 47, 69]),
    shape("iris_R", 299, 137, 15, 28, [41, 47, 69]),
    ...(extra
      ? [
          shape("brow_L", 149, 80, 37, 6, [41, 47, 69]),
          shape("brow_R", 299, 80, 37, 6, [41, 47, 69]),
          shape("lash_L", 149, 105, 41, 5, [41, 47, 69]),
          shape("lash_R", 299, 105, 41, 5, [41, 47, 69]),
        ]
      : []),
    shape("mouth", 224, 220, 38, 10, [101, 36, 51], 4),
  ];
}

export const hasLocalLayers = fs.existsSync("local/layers/order.json");
export function custom(): Layer[] {
  const roles: string[] = JSON.parse(
    fs.readFileSync("local/layers/order.json", "utf8"),
  );
  return roles.map((role) => {
    if (typeof role !== "string" || !/^[a-zA-Z0-9_]+$/.test(role))
      throw Error("INVALID_ROLE");
    return { role, png: fs.readFileSync("local/layers/" + role + ".png") };
  });
}
